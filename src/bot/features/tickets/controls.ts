// The buttons on a ticket's first message: Close, and Claim when claiming is on. Anyone who
// can see the ticket may press them, as with the 🗑️ and 📝 reactions (events.ts), and with
// the same checks.
//
// Close closes at once, with no question: the closed notice's Reopen button undoes it until
// the channel is deleted (close.ts, reopen.ts).

import type { ChannelId } from "../../../lib/snowflake";
import {
	button,
	fail,
	message,
	noAnswer,
	route,
	type BackgroundCtx,
	type Response,
	type Row,
	textWithMentions,
} from "../../framework";
import { isClosingName, isTicketChannel, ticketName } from "./channel";
import { CREATOR_CANT_CLOSE, closeTicket } from "./close";
import { olderMentions, ticketText } from "./messages";
import { loadTicketConfig, type TicketConfig } from "./storage";

const NOT_A_TICKET = "This isn't a ticket any more.";

export const closeButton = route({
	prefix: "TICKET_CLOSE",
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx): Promise<Response> {
		const config = await loadTicketConfig(ctx.guild.id);
		if (!isTicketChannel(config, ctx.guilds.channel(ctx.channelId)))
			return fail(NOT_A_TICKET);
		const closed = await closeTicket(ctx, ctx.channelId, ctx.user);
		if (closed === "refused") return fail(CREATOR_CANT_CLOSE);
		if (closed === "closing")
			return fail("This ticket is already closing.");
		if (closed === "gone") return fail(NOT_A_TICKET);
		return noAnswer; // the notice in the channel says who closed it
	},
});

/** Posts "This ticket has been assigned to …" (`texts.claimed`). */
export async function claimTicket(
	ctx: Pick<BackgroundCtx, "discord" | "guilds" | "guild">,
	channelId: ChannelId,
	config: TicketConfig,
	user: { id: string; name?: string },
): Promise<void> {
	const { content, allowed } = ticketText(
		config,
		"claimed",
		user,
		olderMentions(ctx),
	);
	await ctx.discord.send(
		channelId,
		message(textWithMentions(content, allowed)),
	);
}

export const claimButton = route({
	prefix: "TICKET_CLAIM",
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx) {
		const config = await loadTicketConfig(ctx.guild.id);
		const channel = ctx.guilds.channel(ctx.channelId);
		if (!isTicketChannel(config, channel)) return fail(NOT_A_TICKET);
		if (!config.claiming)
			return fail("Claiming tickets is off on this server.");
		const name = channel?.name ?? "";
		if (isClosingName(name)) return fail("This ticket is closing.");
		if (name === ticketName(ctx.user.id))
			return fail("You can't claim your own ticket.");
		await claimTicket(ctx, ctx.channelId, config, ctx.user);
		return noAnswer;
	},
});

/** The buttons under a new ticket's first message. */
export function controlsRow(config: TicketConfig): Row<never> {
	return [
		button({
			label: "Close",
			emoji: "🗑️",
			style: "danger",
			customId: closeButton.id(),
		}),
		...(config.claiming
			? [
					button({
						label: "Claim",
						emoji: "📝",
						style: "secondary",
						customId: claimButton.id(),
					}),
				]
			: []),
	];
}
