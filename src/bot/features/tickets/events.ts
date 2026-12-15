// What tickets do with messages and reactions in the server:
// - a message in a channel of the ticket category is copied to the transcripts channel
//   (the bot's own too); the creator's first message marks the ticket written (channel.ts)
//   and sends the staff ping;
// - 🗑️ on a message in a ticket closes it, 📝 claims it (when claiming is on), like the
//   Close and Claim buttons (controls.ts);
// - any reaction on the invitation message opens a ticket for whoever reacted.

import type * as d from "discord-api-types/v10";
import type { MessagePayload, ReactionPayload } from "../../framework";
import { ChannelType } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { auditReason } from "../../../lib/text";
import {
	code,
	embed,
	message,
	raw,
	type BackgroundCtx,
	type Embed,
	type Upload,
} from "../../framework";

import { isTicketChannel, topicMark, topicOwner, withMark } from "./channel";
import { CREATOR_CANT_CLOSE, closeTicket } from "./close";
import { whoseTicket } from "./logs";
import { claimRefusal, claimTicket } from "./controls";
import { createTicket } from "./create";
import { olderMentions, staffPing } from "./messages";
import { loadTicketConfig } from "./storage";
import type { ChannelId } from "../../../lib/snowflake";

const log = logger("tickets");

/** How long a reaction on the invitation waits for the bot to copy it before the ticket opens. */
const COPY_REACTION_WAIT_MS = 1000;

/** A received embed as the framework sends one: its text as it was (no escaping). */
function copyEmbed(e: d.APIEmbed): Embed {
	return embed({
		title: e.title === undefined ? undefined : raw(e.title),
		description:
			e.description === undefined ? undefined : raw(e.description),
		url: e.url,
		timestamp: e.timestamp,
		color: e.color,
		footer: e.footer && { text: e.footer.text, iconUrl: e.footer.icon_url },
		image: e.image?.url,
		thumbnail: e.thumbnail?.url,
		author: e.author && {
			name: e.author.name,
			url: e.author.url,
			iconUrl: e.author.icon_url,
		},
		fields: e.fields?.map((f) => ({
			name: raw(f.name),
			value: raw(f.value),
			inline: f.inline,
		})),
	});
}

/**
 * The largest attachment copied to the transcripts: Discord's upload limit for a bot in a
 * server without boosts (a larger one couldn't be uploaded again anyway).
 */
const MAX_COPIED_BYTES = 10 * 1024 * 1024;
/** how long one attachment's download may take */
const DOWNLOAD_TIMEOUT_MS = 30_000;

/** The attachment, downloaded to be uploaded again; undefined if it's too large to copy. */
async function download(a: d.APIAttachment): Promise<Upload | undefined> {
	if (a.size > MAX_COPIED_BYTES) return undefined;
	const res = await fetch(a.url, {
		signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
	});
	if (!res.ok) throw new Error(`attachment download: HTTP ${res.status}`);
	const data = new Uint8Array(await res.arrayBuffer());
	// Discord's size is the file's; a body larger than it isn't that file
	if (data.byteLength > MAX_COPIED_BYTES) return undefined;
	return {
		name: a.filename,
		data,
		contentType: a.content_type,
		spoiler: a.filename.startsWith("SPOILER_") || undefined,
	};
}

/** Copies a message sent in a ticket into the transcripts channel (best effort). */
async function transcribe(
	ctx: BackgroundCtx,
	msg: MessagePayload,
	transcriptsId: ChannelId,
	topic: string | undefined,
): Promise<void> {
	const target = ctx.guilds.channel(transcriptsId);
	// a channel of this server only, whatever the setting holds
	if (
		!target ||
		target.guildId !== msg.guild_id ||
		target.type !== (ChannelType.GuildText as number)
	)
		return;
	// each message is copied with its text (Message Content intent)
	ctx.count("message_content", "ticket_transcript");
	try {
		await ctx.discord.send(transcriptsId, {
			...message(
				raw(
					`${whoseTicket(topicOwner(topic))}: [<@${msg.author.id}>]: ${msg.content}`,
				),
			),
			embeds: msg.embeds[0] ? [copyEmbed(msg.embeds[0])] : [],
		});
		for (const a of msg.attachments) {
			const file = await download(a);
			await ctx.discord.send(
				transcriptsId,
				file
					? { ...message(raw("Attachment:")), files: [file] }
					: message(
							raw(
								`Attachment ${code(a.filename).markdown} is too large to copy (over ${MAX_COPIED_BYTES / 1024 / 1024} MB).`,
							),
						),
			);
		}
	} catch (e) {
		// a transcripts channel the bot can't post in must not stop the staff ping
		log.warn("copying a message to the transcript failed", {
			err: e,
		});
	}
}

/**
 * How long a ticket marked written here is taken as written, whatever guild state says: the
 * gateway's channel update for the mark comes some time after the edit.
 */
const MARKED_FOR_MS = 30_000;

/** The message hook: the tickets this bot process marked written lately are its own. */
export function createTicketMessageHook(): (
	msg: MessagePayload,
	ctx: BackgroundCtx | undefined,
) => Promise<void> {
	/** tickets marked written by this process, until guild state has the mark */
	const marked = new Set<string>();
	return async function onTicketMessage(msg, ctx) {
		if (!ctx) return; // a DM
		const config = await loadTicketConfig(ctx.guild.id);
		const { category, transcripts } = config;
		if (!category) return;
		const channel = ctx.guilds.channel(msg.channel_id);
		if (!channel || channel.categoryId !== category) return;
		// a transcripts channel in the ticket category would copy its own copies, forever
		if (msg.channel_id === transcripts) return;
		if (transcripts) await transcribe(ctx, msg, transcripts, channel.topic);
		const topic = channel.topic ?? "";
		if (
			topicMark(topic) !== "unwritten" ||
			topicOwner(topic) !== msg.author.id ||
			marked.has(msg.channel_id)
		)
			return;
		// taken before the edit: a second message right after must not ping again
		marked.add(msg.channel_id);
		try {
			await ctx.discord.editChannel(
				msg.channel_id,
				{ topic: withMark(topic, "written") },
				auditReason("Ticket written in", {
					id: msg.author.id,
					name: msg.author.username,
				}),
			);
		} catch (e) {
			// not marked: the creator's next message tries again. Logged, not thrown: the
			// hooks run before the message's command, which must still run
			marked.delete(msg.channel_id);
			log.warn("marking a ticket written failed", {
				channel: msg.channel_id,
				err: e,
			});
			return;
		}
		setTimeout(() => marked.delete(msg.channel_id), MARKED_FOR_MS).unref();
		const ping = staffPing(config, olderMentions(ctx));
		if (!ping) return;
		try {
			await ctx.discord.send(msg.channel_id, ping);
		} catch (e) {
			log.warn("the staff ping failed", {
				channel: msg.channel_id,
				err: e,
			});
		}
	};
}

/** The emoji as the reaction routes take it: unicode, or `[a:]name:id`. */
function emojiOf(e: d.APIPartialEmoji): string {
	return e.id
		? `${e.animated ? "a:" : ""}${e.name ?? ""}:${e.id}`
		: (e.name ?? "");
}

export async function onTicketReaction(
	r: ReactionPayload,
	ctx: BackgroundCtx,
): Promise<boolean> {
	if (r.member?.user.bot) return false;
	const config = await loadTicketConfig(ctx.guild.id);
	if (!config.category) return false;
	const channel = ctx.guilds.channel(r.channel_id);
	if (channel?.type !== ChannelType.GuildText) return false;
	const name = channel.name ?? "";
	const user = { id: r.user_id, name: r.member?.user.username };

	if (isTicketChannel(config, channel)) {
		if (r.emoji.name === "📝" && !claimRefusal(config, name, r.user_id)) {
			await claimTicket(ctx, r.channel_id, config, user);
			return true;
		}
		if (r.emoji.name === "🗑️") {
			const closed = await closeTicket(ctx, r.channel_id, {
				...user,
				roles: r.member?.roles ?? [],
			});
			if (closed === "refused")
				await ctx.discord.send(
					r.channel_id,
					message(raw(CREATOR_CANT_CLOSE)),
				);
			return true;
		}
	}
	if (r.message_id === config.invitation?.message) {
		const emoji = emojiOf(r.emoji);
		// the first reaction on the invitation is copied, so members have one to click
		await Promise.race([
			(async () => {
				const users = await ctx.discord.reactionUsers(
					r.channel_id,
					r.message_id,
					emoji,
					4,
				);
				if (users.length === 1)
					await ctx.discord.react(r.channel_id, r.message_id, emoji);
			})(),
			new Promise((done) => setTimeout(done, COPY_REACTION_WAIT_MS)),
		]);
		await ctx.discord.removeReaction(
			r.channel_id,
			r.message_id,
			emoji,
			r.user_id,
		);
		await createTicket(ctx, user, emoji);
		return true;
	}
	return false;
}
