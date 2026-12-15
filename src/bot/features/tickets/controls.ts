// The buttons on a ticket's first message: Close, and Claim when self-assign is on. Anyone
// who can see the ticket may press them, as with the 🗑️ and 📝 reactions on tickets
// opened before the buttons (hooks.ts), and with the same checks.
//
// Close closes at once, with no question: the closed notice's Reopen button undoes it until the
// channel is deleted (close.ts, reopen.ts).

import {
	button,
	fail,
	message,
	none,
	route,
	type Button,
	type Ctx,
	type Response,
	type Row,
	textWithMentions,
} from "../../framework";
import { CREATOR_CANT_CLOSE, closeTicket, mayClose } from "./close";
import { ticketMessage } from "./messages";
import { loadTicketConfig, type TicketConfig } from "./storage";

/** The ticket in this channel: in the ticket category, named ticket-… or closing-…. */
function isTicket(ctx: Ctx, config: TicketConfig): boolean {
	const channel = ctx.guilds.channel(ctx.channelId);
	const name = channel?.name ?? "";
	return (
		config.main.category !== undefined &&
		channel?.categoryId === config.main.category &&
		(name.startsWith("ticket-") || name.startsWith("closing-"))
	);
}

const NOT_A_TICKET = "This isn't a ticket any more.";

export const closeButton = route({
	prefix: "TICKET_CLOSE",
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx): Promise<Response> {
		const config = await loadTicketConfig(ctx.guild.id);
		if (!isTicket(ctx, config)) return fail(NOT_A_TICKET);
		const channel = ctx.guilds.channel(ctx.channelId);
		if ((channel?.name ?? "").startsWith("closing-"))
			return fail("This ticket is already closing.");
		if (!mayClose(ctx, config, channel?.topic ?? "", ctx.user))
			return fail(CREATOR_CANT_CLOSE);
		const closed = await closeTicket(ctx, ctx.channelId, ctx.user);
		if (closed === "refused") return fail(CREATOR_CANT_CLOSE);
		if (closed === "closing")
			return fail("This ticket is already closing.");
		if (closed === "gone") return fail(NOT_A_TICKET);
		return none; // the notice in the channel says who closed it
	},
});

/** Posts "This ticket has been assigned to …" (`messages.selfassign`). */
export async function claimTicket(
	ctx: Pick<Ctx, "discord">,
	channelId: string,
	config: TicketConfig,
	user: { id: string; name?: string },
): Promise<void> {
	const { content, allowed } = ticketMessage(config, "selfassign", user);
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
		if (!isTicket(ctx, config)) return fail(NOT_A_TICKET);
		if (!config.main.enable_assignment)
			return fail("Claiming tickets is off on this server.");
		const name = ctx.guilds.channel(ctx.channelId)?.name ?? "";
		if (name.startsWith("closing-")) return fail("This ticket is closing.");
		if (name === "ticket-" + ctx.user.id)
			return fail("You can't claim your own ticket.");
		await claimTicket(ctx, ctx.channelId, config, ctx.user);
		return none;
	},
});

/** The row under a new ticket's first message; `extra`: other features' buttons (quickrank's). */
export function controlsRow(
	config: TicketConfig,
	extra: readonly Button<never>[] = [],
): Row<never> {
	return [
		button({
			label: "Close",
			emoji: "🗑️",
			style: "danger",
			customId: closeButton.id(),
		}),
		...(config.main.enable_assignment
			? [
					button({
						label: "Claim",
						emoji: "📝",
						style: "secondary",
						customId: claimButton.id(),
					}),
				]
			: []),
		...extra,
	];
}
