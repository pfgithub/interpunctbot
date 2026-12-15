// Closing a ticket: the channel is renamed closing-…, its topic marked ×, a notice says who
// closed it and when the channel goes (with Reopen, reopen.ts), the old logs channel is
// told, the creator DMed (the panel's DM on close), and the channel deleted after the delete
// time (1 minute by default): a timed event, stored (it survives restarts) when it's a
// minute or more away. A ticket reopened meanwhile isn't deleted.
//
// A ticket's state is its channel: the name (ticket-<creator id>, closing-…) and the
// topic's first character (~ nobody wrote yet, + the creator wrote, × closing), with the
// creator mentioned in the topic.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../lib/duration-format";
import { log } from "../../../observability/log";
import { pingUsers } from "../../../lib/mentions";
import { countEvent } from "../../../observability/command-usage";
import {
	button,
	container,
	layout,
	md,
	message,
	raw,
	section,
	timedEvent,
	type BackgroundCtx,
	textWithMentions,
	type View,
} from "../../framework";
import { logNotice } from "./logs";

import { loadTicketConfig, type TicketConfig } from "./storage";

export type TicketCtx = Pick<
	BackgroundCtx,
	"guild" | "guilds" | "discord" | "schedule" | "isScheduled" | "now"
>;

export const DEFAULT_DELETE_TIME = 60 * 1000;

/** The ticket's creator, from its topic; undefined if the topic names no one. */
export function topicOwner(topic: string | undefined): string | undefined {
	return /<@!?([0-9]+?)>/.exec(topic ?? "")?.[1];
}

// tickets this process is closing right now (two 🗑️ at once close once)
const closing = new Set<string>();

/** What cancels or finds a ticket's pending delete. */
function deleteSearch(channelId: string): string {
	return "TICKET_DELETE:" + channelId;
}

export const ticketDelete = timedEvent<{ channel: string }>({
	kind: "ticket_delete",
	parse(data) {
		const channel = (data as { channel?: unknown } | null)?.channel;
		return typeof channel === "string" ? { channel } : undefined;
	},
	async run(ctx, { channel }) {
		const now = await ctx.discord.fetchChannel(channel);
		// deleted by hand, or reopened
		if (!now?.name?.startsWith("closing-")) return;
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

/** The custom_id of the notice's Reopen button (reopen.ts). */
export const REOPEN = "TICKET_REOPEN";

/** Discord's countdown to `ms`: "in a minute". */
export const countdown = (ms: number) => `<t:${Math.floor(ms / 1000)}:R>`;

/** The notice posted when a ticket closes: why, when the channel goes, and Reopen. */
function closedNotice(why: string, deleteAt: number): View {
	return layout([
		container({}, [
			section(
				raw(
					`🔒 ${why} This channel is deleted ${countdown(deleteAt)}.`,
				),
				button({
					label: "Reopen",
					emoji: "🔓",
					style: "secondary",
					customId: REOPEN,
				}),
			),
		]),
	]);
}

/**
 * Whether `closer` may close the ticket: not its creator after they wrote in it, when the
 * server says creators can't close their own (unless they have Manage Channels).
 */
export function mayClose(
	ctx: Pick<TicketCtx, "guild" | "guilds">,
	config: TicketConfig,
	topic: string,
	closer: { id: string; roles: readonly string[] },
): boolean {
	if (
		!config.creatorCannotClose ||
		topicOwner(topic) !== closer.id ||
		!topic.startsWith("+")
	)
		return true;
	const perms = ctx.guilds.guildPermissions(
		ctx.guild.id,
		closer.id,
		closer.roles,
	);
	return perms !== undefined && (perms & P.ManageChannels) !== 0n;
}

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
 * `inactivity`: closed by the autoclose, in the creator's name, after this long unwritten in.
 */
export async function closeTicket(
	ctx: TicketCtx,
	channelId: string,
	closer: { id: string; roles: readonly string[] },
	inactivity?: number,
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
	inactivity: number | undefined,
): Promise<Closed> {
	const config = await loadTicketConfig(ctx.guild.id);
	const channel = await ctx.discord.fetchChannel(channelId);
	if (!channel) return "gone";
	const topic = channel.topic ?? "";
	if (!mayClose(ctx, config, topic, closer)) return "refused";

	const unwritten =
		inactivity === undefined ? undefined : durationFormat(inactivity);
	const deleteTime = config.deleteAfter || DEFAULT_DELETE_TIME;
	const notice = closedNotice(
		unwritten === undefined
			? `Closed by <@${closer.id}>.`
			: `Closed because nothing was written in it for ${unwritten}.`,
		ctx.now() + deleteTime,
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
			// the mark is the first character; a topic without one stays as it is
			topic: /^[~+]/.test(topic) ? "×" + topic.slice(1) : topic,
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
		`Closed by <@${closer.id}>${unwritten === undefined ? "" : " for inactivity"}`,
		"red",
	);
	if (owner && (config.dmOnClose ?? false)) {
		const server =
			md`**${ctx.guilds.guildName(ctx.guild.id) ?? "the server"}**`
				.markdown;
		const opener = config.button?.channel;
		const again = opener
			? ` To open another, use the button in <#${opener}>.`
			: "";
		await ctx.discord
			.dm(
				owner,
				message(
					textWithMentions(
						(unwritten === undefined
							? `Your ticket on ${server} was closed by <@${closer.id}>.`
							: `Your ticket on ${server} closed because nothing was written in it for ${unwritten}.`) +
							again,
						pingUsers(),
					),
				),
			)
			.catch((e: unknown) =>
				log.debug("ticket: could not DM the creator", { err: e }),
			);
	}
	return "closed";
}
