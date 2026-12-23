// What tickets do with messages and reactions in the server:
// - a message in a channel of the ticket category is copied to the transcripts channel and
//   the ticket's forum post (the bot's own too); the creator's first message marks the ticket written (channel.ts)
//   and sends the staff ping;
// - 🗑️ on a message in a ticket closes it, 📝 claims it (when claiming is on), like the
//   Close and Claim buttons (controls.ts);
// - any reaction on the invitation message (set up before the button; the /ticket panel
//   says so and can stop it) opens a ticket for whoever reacted.

import type * as d from "discord-api-types/v10";
import {
	type MessagePayload,
	type ReactionPayload,
	message,
	type BackgroundCtx,
} from "../../framework";
import { ChannelType } from "discord-api-types/v10";
import { logger } from "../../../observability/log";

import { isTicketChannel, topicMark, topicOwner, withMark } from "./channel";
import { closeTicket } from "./close";
import { transcribe } from "./transcripts";
import { claimRefusal, claimTicket } from "./controls";
import { createTicket } from "./create";
import { olderMentions, staffPing } from "./messages";
import { loadTicketConfig } from "./storage";

const log = logger("tickets");

/** How long a reaction on the invitation waits for the bot to copy it before the ticket opens. */
const COPY_REACTION_WAIT_MS = 1000;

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
		await transcribe(ctx, msg, config, channel.topic);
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
				ctx.guildT.framework.format.auditReason(
					ctx.guildT.tickets.audit.writtenIn,
					{ id: msg.author.id, name: msg.author.username },
				),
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
		const ping = staffPing(
			ctx.guildT,
			config,
			msg.author.id,
			olderMentions(ctx),
		);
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
		if (
			r.emoji.name === "📝" &&
			!claimRefusal(ctx.guildT, config, name, r.user_id)
		) {
			await claimTicket(ctx, r.channel_id, config, user);
			return true;
		}
		if (r.emoji.name === "🗑️") {
			const closed = await closeTicket(
				ctx,
				r.channel_id,
				{ ...user, roles: r.member?.roles ?? [] },
				undefined,
				// reacted to on the first message, most likely
				r.message_id,
			);
			if (closed === "refused")
				await ctx.discord.send(
					r.channel_id,
					message(ctx.guildT.tickets.close.creatorCantClose),
				);
			return true;
		}
	}
	if (
		r.message_id === config.invitation?.message &&
		!config.invitationStopped
	) {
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
		await createTicket(ctx, user, { byReaction: true });
		return true;
	}
	return false;
}
