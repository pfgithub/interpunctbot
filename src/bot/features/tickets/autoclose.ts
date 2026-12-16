// Autoclose (the panel's "Close tickets nobody wrote in"): a ticket nobody wrote in is closed
// after the set time. "Nobody wrote" is the topic's mark (channel.ts): unwritten until the
// creator's first message (events.ts). When a quarter of the time is left (at most an hour),
// the creator is told when it closes and that a message keeps it open.

import { number, object, snowflake, type Infer } from "../../../db/stored-json";
import { pingUsers } from "../../../lib/allowed-mentions";
import { message, textWithMentions, timedEvent } from "../../framework";
import { isTicketChannel, topicMark } from "./channel";
import { loadTicketConfig } from "./storage";
import { closeTicket, countdown, type TicketCtx } from "./close";
import type { ChannelId, UserId } from "../../../lib/snowflake";
import { HOUR, MINUTE } from "../../../lib/time-units";

const PAYLOAD = object({
	channel: snowflake.channel,
	creator: snowflake.user,
	/** the autoclose setting when the ticket opened, in ms, for the notice (a stored name) */
	after: number,
});
type Payload = Infer<typeof PAYLOAD>;

const parse = (data: unknown): Payload | undefined =>
	PAYLOAD(data, "ticket autoclose", []);

/**
 * Whether it's still a ticket nobody wrote in; false once it's deleted, moved out of the
 * category, or tickets are off (their open channels stay).
 */
async function isUnwritten(
	ctx: Pick<TicketCtx, "discord" | "guild">,
	channelId: ChannelId,
): Promise<boolean> {
	const channel = await ctx.discord.fetchChannel(channelId);
	if (topicMark(channel?.topic) !== "unwritten") return false;
	const config = await loadTicketConfig(ctx.guild.id);
	return isTicketChannel(config, channel);
}

export const autoclose = timedEvent<Payload>({
	kind: "ticket_autoclose",
	parse,
	async run(ctx, { channel, creator, after }) {
		if (!(await isUnwritten(ctx, channel))) return;
		await closeTicket(ctx, channel, { id: creator, roles: [] }, after);
	},
});

/** The warning before the autoclose. */
export const autocloseWarning = timedEvent<Payload>({
	kind: "ticket_autoclose_warn",
	parse,
	async run(ctx, { channel, creator, after }, { due }) {
		if (!(await isUnwritten(ctx, channel))) return;
		await ctx.discord.send(
			channel,
			message(
				textWithMentions(
					`<@${creator}>, this ticket closes ${countdown(due + warnBeforeMs(after))} because nothing has been written in it yet. Write a message to keep it open.`,
					pingUsers(creator),
				),
			),
		);
	},
});

/** An autoclose shorter than this has no warning. */
const WARNED_FROM_MS = 4 * MINUTE;

/** How long before the autoclose the warning comes; 0 for none (a short autoclose). */
function warnBeforeMs(afterMs: number): number {
	return afterMs >= WARNED_FROM_MS ? Math.min(afterMs / 4, HOUR) : 0;
}

/** Schedules a new ticket's autoclose, and its warning. */
export async function scheduleAutoclose(
	ctx: Pick<TicketCtx, "schedule">,
	channel: ChannelId,
	creator: UserId,
	afterMs: number,
): Promise<void> {
	const payload = { channel, creator, after: afterMs };
	const key = autocloseKey(channel);
	await ctx.schedule(autoclose, payload, { in: afterMs, key });
	const beforeMs = warnBeforeMs(afterMs);
	if (beforeMs)
		await ctx.schedule(autocloseWarning, payload, {
			in: afterMs - beforeMs,
			key,
		});
}

/** What finds a ticket's autoclose and its warning (timed_events.key). */
function autocloseKey(channelId: string): string {
	return "TICKET_AUTOCLOSE:" + channelId;
}
