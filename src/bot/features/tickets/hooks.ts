// What tickets do with messages and reactions in the server:
// - a message in a channel of the ticket category is copied to the transcripts channel
//   (the bot's own too); the creator's first message marks the ticket active (topic ~ → +)
//   and sends the staff ping;
// - 🗑️ on a message in a ticket closes it, 📝 claims it (self-assign): the reactions on
//   tickets opened before the buttons (controls.ts), which work on any ticket;
// - any reaction on the invitation message opens a ticket for whoever reacted.

import type * as d from "discord-api-types/v10";
import { ChannelType } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { mentionsIn } from "../../../lib/allowed-mentions";
import { countEvent } from "../../../observability/command-usage";
import {
	embed,
	message,
	raw,
	type BackgroundCtx,
	type Embed,
	type Upload,
	textWithMentions,
} from "../../framework";

import { CREATOR_CANT_CLOSE, closeTicket, topicOwner } from "./close";
import { whoseTicket } from "./logs";
import { claimTicket } from "./controls";
import { createTicket } from "./create";

import { ticketConfig } from "./storage";

const log = logger("tickets");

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

async function download(a: d.APIAttachment): Promise<Upload> {
	const res = await fetch(a.url);
	if (!res.ok) throw new Error(`attachment download: HTTP ${res.status}`);
	return {
		name: a.filename,
		data: new Uint8Array(await res.arrayBuffer()),
		contentType: a.content_type,
		spoiler: a.filename.startsWith("SPOILER_") || undefined,
	};
}

/** Copies a message sent in a ticket into the transcripts channel (best effort). */
async function transcribe(
	ctx: BackgroundCtx,
	msg: d.GatewayMessageCreateDispatchData,
	transcriptsId: string,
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
	countEvent("message_content", "ticket_transcript", msg.guild_id);
	try {
		await ctx.discord.send(transcriptsId, {
			...message(
				raw(
					`${whoseTicket(topicOwner(topic))}: [<@${msg.author.id}>]: ${msg.content}`,
				),
			),
			embeds: msg.embeds[0] ? [copyEmbed(msg.embeds[0])] : [],
		});
		for (const a of msg.attachments)
			await ctx.discord.send(transcriptsId, {
				...message(raw("Attachment:")),
				files: [await download(a)],
			});
	} catch (e) {
		// a transcripts channel the bot can't post in must not stop the staff ping
		log.warn("copying a message to the transcript failed", {
			err: e,
		});
	}
}

export async function onTicketMessage(
	msg: d.GatewayMessageCreateDispatchData,
	ctx: BackgroundCtx | undefined,
): Promise<void> {
	if (!ctx) return; // a DM
	const config = await ticketConfig(ctx.guild.id);
	const { category, transcripts, ping } = config.main;
	if (!category) return;
	const channel = ctx.guilds.channel(msg.channel_id);
	if (!channel || channel.categoryId !== category) return;
	// a transcripts channel in the ticket category would copy its own copies, forever
	if (msg.channel_id === transcripts) return;
	if (transcripts) await transcribe(ctx, msg, transcripts, channel.topic);
	const topic = channel.topic ?? "";
	if (topic.startsWith("~") && topic.includes(msg.author.id)) {
		await ctx.discord.editChannel(
			msg.channel_id,
			{ topic: topic.replace("~", "+") },
			"active",
		);
		if (ping)
			// the staff ping (usually a role): what its setter could ping; older configs:
			// whoever it mentions
			await ctx.discord.send(
				msg.channel_id,
				message(
					textWithMentions(
						ping,
						config.main.pingMentions ?? mentionsIn(ping),
					),
				),
			);
	}
}

/** The emoji as the reaction routes take it: unicode, or `[a:]name:id`. */
function emojiOf(e: d.APIPartialEmoji): string {
	return e.id
		? `${e.animated ? "a:" : ""}${e.name ?? ""}:${e.id}`
		: (e.name ?? "");
}

export async function onTicketReaction(
	r: d.GatewayMessageReactionAddDispatchData,
	ctx: BackgroundCtx,
): Promise<boolean> {
	if (r.member?.user.bot) return false;
	const config = await ticketConfig(ctx.guild.id);
	const { category, invitation } = config.main;
	if (!category) return false;
	const channel = ctx.guilds.channel(r.channel_id);
	if (channel?.type !== ChannelType.GuildText) return false;
	const name = channel.name ?? "";
	const user = { id: r.user_id, name: r.member?.user.username };

	if (channel.categoryId === category) {
		if (
			r.emoji.name === "📝" &&
			config.main.enable_assignment &&
			name !== "ticket-" + r.user_id &&
			!name.startsWith("closing-")
		) {
			await claimTicket(ctx, r.channel_id, config, user);
			return true;
		}
		if (
			r.emoji.name === "🗑️" &&
			(name.startsWith("ticket-") || name.startsWith("closing-"))
		) {
			const closed = await closeTicket(ctx, r.channel_id, {
				id: r.user_id,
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
	if (r.message_id === invitation?.message) {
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
			new Promise((done) => setTimeout(done, 1000)),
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
