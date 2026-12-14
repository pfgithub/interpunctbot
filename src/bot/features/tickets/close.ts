// Closing a ticket: the channel is renamed closing-…, its topic marked ×, the closer named
// in it, the old logs channel told, the creator DMed (`ticket dmonclose`), and the channel
// deleted after the delete time (`ticket deletetime`, 1 minute by default): a timed event,
// stored (it survives restarts) when it's a minute or more away.
//
// A ticket's state is its channel: the name (ticket-<creator id>, closing-…) and the
// topic's first character (~ nobody wrote yet, + the creator wrote, × closing), with the
// creator mentioned in the topic.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../lib/duration-format";
import { log } from "../../../observability/log";
import { pingUsers } from "../../../lib/mentions";
import { countEvent } from "../../../observability/usage";
import {
	md,
	message,
	raw,
	timedEvent,
	type BackgroundCtx,
	textWithMentions,
} from "../../framework";
import { logNotice } from "./logs";

import { ticketConfig } from "./storage";

export type TicketCtx = Pick<
	BackgroundCtx,
	"guild" | "guilds" | "discord" | "schedule" | "isScheduled" | "now"
>;

export const DEFAULT_DELETE_TIME = 60 * 1000;

/** The ticket's creator, from its topic ("ERNOID" if there's none). */
export function topicOwner(topic: string | undefined): string {
	return /<@!?([0-9]+?)>/.exec(topic ?? "")?.[1] ?? "ERNOID";
}

// tickets this process is closing right now (two 🗑️ at once close once)
const closing = new Set<string>();

/** What cancels or finds a ticket's pending delete. */
export function deleteSearch(channelId: string): string {
	return "TICKET_DELETE:" + channelId;
}

export const ticketDelete = timedEvent<{ channel: string }>({
	kind: "ticket_delete",
	parse(data) {
		const channel = (data as { channel?: unknown } | null)?.channel;
		return typeof channel === "string" ? { channel } : undefined;
	},
	async run(ctx, { channel }) {
		if (!(await ctx.discord.fetchChannel(channel))) return; // deleted by hand
		try {
			await ctx.discord.deleteChannel(channel);
		} catch (e) {
			log.warn("ticket: could not delete the channel", { err: e });
			await ctx.discord.send(
				channel,
				message(
					raw(
						":x: There was an error deleting this channel. Maybe I don't have permissions?",
					),
				),
			);
			return;
		}
		countEvent("ticket", "closed", ctx.guild.id);
	},
});

/**
 * How a close went: closed (or closed again after its delete was lost), refused (the
 * creator may not close it, `ticket creatorcanclose`), already closing, or the channel is
 * gone.
 */
export type Closed = "closed" | "refused" | "closing" | "gone";

export const CREATOR_CANT_CLOSE =
	"You cannot close your own ticket after sending messages in it.";

/**
 * Closes the ticket in `channelId` as `closer` (`roles`: theirs, for the creator check).
 * `inactivity`: closed by the autoclose, in the creator's name.
 */
export async function closeTicket(
	ctx: TicketCtx,
	channelId: string,
	closer: { id: string; roles: readonly string[] },
	inactivity = false,
): Promise<Closed> {
	if (closing.has(channelId)) return "closing";
	closing.add(channelId);
	try {
		return await close(ctx, channelId, closer, inactivity);
	} catch (e) {
		await ctx.discord
			.send(
				channelId,
				message(raw(":x: There was an error closing the ticket.")),
			)
			.catch(() => {});
		throw e;
	} finally {
		closing.delete(channelId);
	}
}

async function close(
	ctx: TicketCtx,
	channelId: string,
	closer: { id: string; roles: readonly string[] },
	inactivity: boolean,
): Promise<Closed> {
	const config = await ticketConfig(ctx.guild.id);
	const channel = await ctx.discord.fetchChannel(channelId);
	if (!channel) return "gone";
	const topic = channel.topic ?? "";
	if (
		config.main.creator_cannot_close &&
		topic.includes(closer.id) &&
		topic.startsWith("+")
	) {
		const perms = ctx.guilds.guildPermissions(
			ctx.guild.id,
			closer.id,
			closer.roles,
		);
		if (!(perms !== undefined && perms & P.ManageChannels))
			return "refused";
	}

	const forInactivity = inactivity ? " for inactivity" : "";
	const deleteTime = config.main.deletetime || DEFAULT_DELETE_TIME;
	const notice = message(
		raw(
			`Ticket closed by <@${closer.id}>${forInactivity}. This channel will be deleted in ${durationFormat(deleteTime)}.`,
		),
	);
	const scheduleDelete = () =>
		ctx.schedule(
			ticketDelete,
			{ channel: channelId },
			{ in: deleteTime, search: deleteSearch(channelId) },
		);

	if (topic.startsWith("×") || (channel.name ?? "").startsWith("closing-")) {
		// closing already: its delete is on the way, unless it was lost (a delete under a
		// minute is a timer, gone after a restart), and then this closes it again
		if (await ctx.isScheduled(deleteSearch(channelId))) return "closing";
		await ctx.discord.send(channelId, notice);
		await scheduleDelete();
		return "closed";
	}

	await ctx.discord.editChannel(
		channelId,
		{
			name: "closing-" + (channel.name ?? ""),
			topic: topic.replace("~", "×").replace("+", "×"),
		},
		"Ticket closed by <@" + closer.id + ">",
	);
	await ctx.discord.send(channelId, notice);
	await scheduleDelete();
	const owner = topicOwner(topic);
	await logNotice(
		ctx,
		config,
		owner,
		`Closed by <@${closer.id}>${forInactivity}`,
		"red",
	);
	if (config.main.dm_on_close ?? false) {
		const invitation = config.main.invitation?.channel;
		const where = invitation
			? `<#${invitation}>`
			: md`${ctx.guilds.guildName(ctx.guild.id) ?? "the server"}`
					.markdown;
		await ctx.discord
			.dm(
				owner,
				message(
					textWithMentions(
						`Your ticket in ${where} was closed by <@${closer.id}>.`,
						pingUsers(closer.id),
					),
				),
			)
			.catch((e: unknown) =>
				log.debug("ticket: could not DM the creator", { err: e }),
			);
	}
	return "closed";
}
