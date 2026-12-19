// Autoclose (the panel's "Close tickets nobody writes in"): a ticket is closed after the set
// time. By default only a ticket nobody wrote in: "nobody wrote" is the topic's mark
// (channel.ts), unwritten until the creator's first message (events.ts). With
// `autocloseInactive`, any ticket nobody wrote in for that long: any message but the bot's
// starts the time again. Nothing is stored per message: when the close comes due, it looks at
// the ticket's latest messages and, if one is newer, waits again from it.
//
// When a quarter of the time is left (at most an hour), the creator is told when it closes,
// with Keep open, which starts the time again (and so does a message).

import { number, object, snowflake, type Infer } from "../../../db/stored-json";
import {
	button,
	container,
	fail,
	layout,
	mention,
	message,
	route,
	textBlock,
	timedEvent,
	update,
	type Text,
} from "../../framework";
import { isClosingName, isTicketChannel, topicMark } from "./channel";
import { loadTicketConfig, type TicketConfig } from "./storage";
import { closeTicket, countdown, type TicketCtx } from "./close";
import {
	snowflakeTime,
	type ChannelId,
	type UserId,
} from "../../../lib/snowflake";
import { HOUR, MINUTE } from "../../../lib/time-units";

const PAYLOAD = object(
	{
		channel: snowflake.channel,
		creator: snowflake.user,
		/** the autoclose setting when the ticket opened, in ms, for the notice (a stored name) */
		after: number,
	},
	{
		/** when its time started (ms): the ticket opened, or Keep open was pressed */
		from: number,
	},
);
type Payload = Infer<typeof PAYLOAD>;

const parse = (data: unknown): Payload | undefined =>
	PAYLOAD(data, "ticket autoclose", []);

/** How many of a ticket's latest messages are looked through for one that isn't the bot's. */
const LOOKED_AT = 50;
/** A close due this much early still closes: clocks and timers differ by a little. */
const SLACK_MS = 100;

/**
 * The ticket as the autoclose sees it: still an open ticket of this server (not deleted,
 * moved out of the category or closing, and tickets are on), with the settings and its
 * topic's mark; undefined otherwise.
 */
async function openTicket(
	ctx: Pick<TicketCtx, "discord" | "guild">,
	channelId: ChannelId,
): Promise<{ config: TicketConfig; unwritten: boolean } | undefined> {
	const channel = await ctx.discord.fetchChannel(channelId);
	const config = await loadTicketConfig(ctx.guild.id);
	if (!isTicketChannel(config, channel) || isClosingName(channel?.name ?? ""))
		return undefined;
	const mark = topicMark(channel?.topic);
	if (mark === "closing") return undefined;
	return { config, unwritten: mark === "unwritten" };
}

/** The autoclose for quiet tickets, when it's on: its time (ms). */
const quietAfter = (config: TicketConfig): number | undefined =>
	config.autocloseInactive ? config.autoclose : undefined;

/**
 * When the ticket last had a message that isn't the bot's (ms), and no earlier than `from`
 * (its time started then).
 */
async function lastActivity(
	ctx: Pick<TicketCtx, "discord" | "guilds">,
	channelId: ChannelId,
	from: number,
): Promise<number> {
	const bot = ctx.guilds.botUserId;
	const latest = await ctx.discord.messages(channelId, LOOKED_AT);
	const theirs = latest.find((m) => m.authorId !== bot);
	return Math.max(from, theirs ? snowflakeTime(theirs.id) : 0);
}

export const autoclose = timedEvent<Payload>({
	kind: "ticket_autoclose",
	parse,
	async run(ctx, payload) {
		const { channel, creator, after } = payload;
		const ticket = await openTicket(ctx, channel);
		if (!ticket) return;
		const quiet = quietAfter(ticket.config);
		if (quiet !== undefined) {
			const since = await lastActivity(ctx, channel, payload.from ?? 0);
			if (ctx.now() - since < quiet - SLACK_MS) {
				// written in since: the time starts again from the latest message
				await restartAutoclose(ctx, channel, creator, quiet, since);
				return;
			}
			await closeTicket(ctx, channel, { id: creator, roles: [] }, quiet);
			return;
		}
		if (!ticket.unwritten) return;
		await closeTicket(ctx, channel, { id: creator, roles: [] }, after);
	},
});

/** The warning before the autoclose, with Keep open. */
export const autocloseWarning = timedEvent<Payload>({
	kind: "ticket_autoclose_warn",
	parse,
	async run(ctx, payload, { due }) {
		const { channel, creator, after } = payload;
		const ticket = await openTicket(ctx, channel);
		if (!ticket) return;
		const t = ctx.guildT;
		const who = mention({ user: creator, ping: true });
		const quiet = quietAfter(ticket.config);
		let text: Text;
		if (quiet !== undefined) {
			const since = await lastActivity(ctx, channel, payload.from ?? 0);
			const closesAt = since + quiet;
			// written in since: the autoclose waits again when it comes due
			if (closesAt - ctx.now() > warnBeforeMs(quiet) + SLACK_MS) return;
			text = t.tickets.autocloseQuietWarning(
				who,
				countdown(closesAt),
				t.framework.format.duration(quiet),
			);
		} else {
			if (!ticket.unwritten) return;
			text = t.tickets.autocloseWarning(
				who,
				countdown(due + warnBeforeMs(after)),
			);
		}
		await ctx.discord.send(
			channel,
			message(text, [
				[
					button({
						label: t.tickets.keepOpen.button,
						emoji: "🔓",
						style: "secondary",
						customId: keepOpenButton.id(
							creator,
							String(quiet ?? after),
						),
					}),
				],
			]),
		);
	},
});

/** An autoclose shorter than this has no warning. */
const WARNED_FROM_MS = 4 * MINUTE;

/** How long before the autoclose the warning comes; 0 for none (a short autoclose). */
function warnBeforeMs(afterMs: number): number {
	return afterMs >= WARNED_FROM_MS ? Math.min(afterMs / 4, HOUR) : 0;
}

/** Schedules a ticket's autoclose `afterMs` from `from` (ms), and its warning. */
export async function scheduleAutoclose(
	ctx: Pick<TicketCtx, "schedule" | "now">,
	channel: ChannelId,
	creator: UserId,
	afterMs: number,
	from: number,
): Promise<void> {
	const payload = { channel, creator, after: afterMs, from };
	const key = autocloseKey(channel);
	const dueIn = Math.max(0, from + afterMs - ctx.now());
	await ctx.schedule(autoclose, payload, { in: dueIn, key });
	const beforeMs = warnBeforeMs(afterMs);
	if (beforeMs && dueIn > beforeMs)
		await ctx.schedule(autocloseWarning, payload, {
			in: dueIn - beforeMs,
			key,
		});
}

/** Cancels the ticket's autoclose and its warning, and schedules them from `from`. */
export async function restartAutoclose(
	ctx: Pick<TicketCtx, "schedule" | "cancelScheduled" | "now">,
	channel: ChannelId,
	creator: UserId,
	afterMs: number,
	from: number,
): Promise<void> {
	await ctx.cancelScheduled(autocloseKey(channel));
	await scheduleAutoclose(ctx, channel, creator, afterMs, from);
}

/** What finds a ticket's autoclose and its warning (timed_events.key). */
function autocloseKey(channelId: string): string {
	return "TICKET_AUTOCLOSE:" + channelId;
}

/**
 * Keep open, on the warning (`TICKET_KEEPOPEN|<creator>|<ms>`): the ticket's time starts
 * again from now, and the warning says who kept it open.
 */
export const keepOpenButton = route({
	prefix: "TICKET_KEEPOPEN",
	requires: { guild: true },
	// the creator and the time the bot put in its own custom_id
	parse: ([creator, after]) => {
		const ms = Number(after);
		return creator && ms > 0
			? { creator: creator as UserId, after: ms }
			: undefined;
	},
	async handle(ctx, { creator, after }) {
		if (!(await openTicket(ctx, ctx.channelId)))
			return fail(ctx.t.tickets.controls.notATicket);
		await restartAutoclose(ctx, ctx.channelId, creator, after, ctx.now());
		// the warning is the server's
		return update(
			layout([
				container({}, [
					textBlock(
						ctx.guildT.tickets.keepOpen.keptBy(
							mention({ user: ctx.user.id, ping: false }),
						),
					),
				]),
			]),
		);
	},
});
