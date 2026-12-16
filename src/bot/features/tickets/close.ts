// Closing a ticket: the channel is renamed closing-… and its topic marked closing
// (channel.ts), a notice says who closed it and when the channel goes (with Reopen,
// reopen.ts), the logs channel is told, the creator gets a direct message (the panel's "Tell
// the member when it closes"), and the channel is deleted after the delete time (1 minute by
// default): a timed event, stored (it survives restarts) when it's a minute or more away. A
// ticket reopened meanwhile isn't deleted.

import { hasPermissions } from "../../../lib/permissions";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../lib/duration-format";
import { logger } from "../../../observability/log";
import { pingUsers } from "../../../lib/allowed-mentions";
import { object, snowflake, type Infer } from "../../../db/stored-json";
import {
	button,
	container,
	layout,
	markup,
	message,
	raw,
	section,
	timedEvent,
	type BackgroundCtx,
	textWithMentions,
	type View,
	emoji,
} from "../../framework";
import {
	closingName,
	isClosingName,
	topicMark,
	topicOwner,
	withMark,
} from "./channel";
import { logNotice, whoseTicket } from "./logs";
import { loadTicketConfig, type TicketConfig } from "./storage";
import type { ChannelId, RoleId, UserId } from "../../../lib/snowflake";
import { auditReason } from "../../../lib/text";
import { MINUTE } from "../../../lib/time-units";

const log = logger("tickets");

export type TicketCtx = Pick<
	BackgroundCtx,
	| "guild"
	| "guilds"
	| "discord"
	| "schedule"
	| "isScheduled"
	| "count"
	| "now"
	| "guildT"
>;

/** Who closes a ticket: their roles are for the creator check (`creatorCannotClose`). */
type Closer = { id: UserId; name?: string; roles: readonly RoleId[] };

/** How long a closed ticket's channel stays when the server hasn't said. */
export const DEFAULT_DELETE_AFTER_MS = MINUTE;

/** How long a closed ticket's channel stays on this server. */
export const deleteAfterMs = (config: TicketConfig): number =>
	config.deleteAfter || DEFAULT_DELETE_AFTER_MS;

// tickets this process is closing right now (two 🗑️ at once close once)
const closing = new Set<string>();

/** What finds a ticket's pending delete (timed_events.key). */
export function deleteKey(channelId: string): string {
	return "TICKET_DELETE:" + channelId;
}

const DELETE_PAYLOAD = object({ channel: snowflake.channel });

export const ticketDelete = timedEvent<Infer<typeof DELETE_PAYLOAD>>({
	kind: "ticket_delete",
	parse: (data) => DELETE_PAYLOAD(data, "ticket delete", []),
	async run(ctx, { channel }) {
		const now = await ctx.discord.fetchChannel(channel);
		// deleted by hand, or reopened
		if (!isClosingName(now?.name ?? "")) return;
		try {
			await ctx.discord.deleteChannel(channel);
		} catch (e) {
			log.warn("deleting the channel failed", { err: e });
			await ctx.discord.send(
				channel,
				message(
					raw(
						`${emoji("error")} There was an error deleting this channel. Maybe I don't have permissions?`,
					),
				),
			);
			return;
		}
		ctx.count("ticket", "closed");
	},
});

/** The custom_id of the notice's Reopen button (reopen.ts). */
export const REOPEN_ID = "TICKET_REOPEN";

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
					customId: REOPEN_ID,
				}),
			),
		]),
	]);
}

/**
 * Whether `closer` may close the ticket: not its creator after they wrote in it, when the
 * server says creators can't close their own (unless they have Manage Channels).
 */
function mayClose(
	ctx: Pick<TicketCtx, "guild" | "guilds">,
	config: TicketConfig,
	topic: string,
	closer: Closer,
): boolean {
	if (
		!config.creatorCannotClose ||
		topicOwner(topic) !== closer.id ||
		topicMark(topic) !== "written"
	)
		return true;
	const perms = ctx.guilds.guildPermissions(
		ctx.guild.id,
		closer.id,
		closer.roles,
	);
	return hasPermissions(perms, P.ManageChannels) === true;
}

/**
 * How a close went: closed (or closed again after its delete was lost), refused (the
 * creator may not close it: `creatorCannotClose`), already closing, or the channel is gone.
 */
export type CloseResult = "closed" | "refused" | "closing" | "gone";

export const CREATOR_CANT_CLOSE =
	"You cannot close your own ticket after sending messages in it.";

/**
 * Closes the ticket in `channelId` as `closer`.
 * `inactiveMs`: closed by the autoclose, in the creator's name, after this long unwritten in.
 */
export async function closeTicket(
	ctx: TicketCtx,
	channelId: ChannelId,
	closer: Closer,
	inactiveMs?: number,
): Promise<CloseResult> {
	if (closing.has(channelId)) return "closing";
	closing.add(channelId);
	try {
		return await close(ctx, channelId, closer, inactiveMs);
	} catch (e) {
		await ctx.discord
			.send(
				channelId,
				message(
					raw(
						`${emoji("error")} There was an error closing the ticket.`,
					),
				),
			)
			.catch(() => {});
		throw e;
	} finally {
		closing.delete(channelId);
	}
}

async function close(
	ctx: TicketCtx,
	channelId: ChannelId,
	closer: Closer,
	inactiveMs: number | undefined,
): Promise<CloseResult> {
	const config = await loadTicketConfig(ctx.guild.id);
	const channel = await ctx.discord.fetchChannel(channelId);
	if (!channel) return "gone";
	const topic = channel.topic ?? "";
	if (!mayClose(ctx, config, topic, closer)) return "refused";

	const unwritten =
		inactiveMs === undefined ? undefined : durationFormat(inactiveMs);
	const deleteAfter = deleteAfterMs(config);
	const notice = closedNotice(
		unwritten === undefined
			? `Closed by <@${closer.id}>.`
			: `Closed because nothing was written in it for ${unwritten}.`,
		ctx.now() + deleteAfter,
	);
	const scheduleDelete = () =>
		ctx.schedule(
			ticketDelete,
			{ channel: channelId },
			{ in: deleteAfter, key: deleteKey(channelId) },
		);

	if (topicMark(topic) === "closing" || isClosingName(channel.name ?? "")) {
		// closing already: its delete is on the way, unless it was lost (a delete under a
		// minute is a timer, gone after a restart), and then this closes it again
		if (await ctx.isScheduled(deleteKey(channelId))) return "closing";
		await scheduleDelete();
		await ctx.discord.send(channelId, notice);
		return "closed";
	}

	await ctx.discord.editChannel(
		channelId,
		{
			name: closingName(channel.name ?? ""),
			topic: withMark(topic, "closing"),
		},
		auditReason("Ticket closed", closer),
	);
	// scheduled as soon as the channel is named closing-: a 🗑️ (or Close) that sees the
	// name, even in another process, finds the delete and leaves the ticket alone. Not before
	// the rename: the delete deletes only a channel named closing- (ticketDelete).
	await scheduleDelete();
	await ctx.discord.send(channelId, notice);
	const owner = topicOwner(topic);
	await logNotice(
		ctx,
		config,
		unwritten === undefined
			? `🔒 ${whoseTicket(owner)} was closed by <@${closer.id}>.`
			: `🔒 ${whoseTicket(owner)} closed: nothing was written in it for ${unwritten}.`,
	);
	if (owner && config.dmOnClose) {
		const server =
			markup`**${ctx.guilds.guildName(ctx.guild.id) ?? "the server"}**`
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
				log.debug("messaging the creator failed", { err: e }),
			);
	}
	return "closed";
}
