// Autoclose (`ticket autoclose`): a ticket nobody wrote in is closed after the set time.
// "Nobody wrote" is the topic's marker: `~` until the creator's first message turns it
// into `+` (src/commands/ticket.ts onMessage).

import { durationFormat } from "../../../durationFormat";
import { message, raw, timedEvent } from "../../framework";
import { closeForInactivity } from "./legacy";

type Payload = {
	channel: string;
	creator: string;
	/** the autoclose setting when the ticket opened, for the notice */
	after: number;
};

export const autoclose = timedEvent<Payload>({
	kind: "ticket_autoclose",
	parse(data) {
		const p = data as Partial<Payload> | null;
		if (
			typeof p?.channel !== "string" ||
			typeof p.creator !== "string" ||
			typeof p.after !== "number"
		)
			return undefined;
		return { channel: p.channel, creator: p.creator, after: p.after };
	},
	async run(ctx, { channel, creator, after }) {
		const now = await ctx.discord.fetchChannel(channel);
		if (!now?.topic?.startsWith("~")) return; // deleted, or the creator wrote
		await ctx.discord.send(
			channel,
			message(raw(durationFormat(after) + " inactivity")),
		);
		await closeForInactivity(ctx.guild.id, channel, creator);
	},
});

/** What cancels a ticket's autoclose. */
export function autocloseSearch(channelId: string): string {
	return "TICKET_AUTOCLOSE:" + channelId;
}
