// Autoclose (the panel's autoclose time): a ticket nobody wrote in is closed after the set
// time. "Nobody wrote" is the topic's marker: `~` until the creator's first message turns it
// into `+` (hooks.ts). When a quarter of the time is left (at most an hour), the creator is
// told when it closes and that a message keeps it open.

import { pingUsers } from "../../../lib/allowed-mentions";
import { message, textWithMentions, timedEvent } from "../../framework";
import { closeTicket, countdown, type TicketCtx } from "./close";

type Payload = {
	channel: string;
	creator: string;
	/** the autoclose setting when the ticket opened, for the notice */
	after: number;
};

function parse(data: unknown): Payload | undefined {
	const p = data as Partial<Payload> | null;
	if (
		typeof p?.channel !== "string" ||
		typeof p.creator !== "string" ||
		typeof p.after !== "number"
	)
		return undefined;
	return { channel: p.channel, creator: p.creator, after: p.after };
}

export const autoclose = timedEvent<Payload>({
	kind: "ticket_autoclose",
	parse,
	async run(ctx, { channel, creator, after }) {
		const now = await ctx.discord.fetchChannel(channel);
		if (!now?.topic?.startsWith("~")) return; // deleted, or the creator wrote
		await closeTicket(ctx, channel, { id: creator, roles: [] }, after);
	},
});

/** The warning before the autoclose. */
export const autocloseWarning = timedEvent<Payload>({
	kind: "ticket_autoclose_warn",
	parse,
	async run(ctx, { channel, creator, after }, { due }) {
		const now = await ctx.discord.fetchChannel(channel);
		if (!now?.topic?.startsWith("~")) return;
		await ctx.discord.send(
			channel,
			message(
				textWithMentions(
					`<@${creator}>, this ticket closes ${countdown(due + warnBefore(after))} because nothing has been written in it yet. Write a message to keep it open.`,
					pingUsers(creator),
				),
			),
		);
	},
});

const HOUR = 60 * 60 * 1000;

/** How long before the autoclose the warning comes; 0 for none (a short autoclose). */
function warnBefore(after: number): number {
	return after >= 4 * 60 * 1000 ? Math.min(after / 4, HOUR) : 0;
}

/** Schedules a new ticket's autoclose, and its warning. */
export async function scheduleAutoclose(
	ctx: Pick<TicketCtx, "schedule">,
	channel: string,
	creator: string,
	after: number,
): Promise<void> {
	const payload = { channel, creator, after };
	const search = autocloseSearch(channel);
	await ctx.schedule(autoclose, payload, { in: after, search });
	const before = warnBefore(after);
	if (before)
		await ctx.schedule(autocloseWarning, payload, {
			in: after - before,
			search,
		});
}

/** What cancels a ticket's autoclose. */
function autocloseSearch(channelId: string): string {
	return "TICKET_AUTOCLOSE:" + channelId;
}
