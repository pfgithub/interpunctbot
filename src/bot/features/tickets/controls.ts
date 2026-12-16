// The buttons on a ticket's first message: Close, and Claim when claiming is on. Anyone who
// can see the ticket may press them, as with the 🗑️ and 📝 reactions (events.ts), and with
// the same checks.
//
// Claim posts the claim notice, and the first message then says who claimed it (pressed
// again by someone else, it says the newer one). The 📝 reaction only posts the notice: it
// can be on any message.
//
// Close closes at once, with no question: the closed notice's Reopen button undoes it until
// the channel is deleted (close.ts, reopen.ts).

import type { ChannelId, UserId } from "../../../lib/snowflake";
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
	update,
} from "../../framework";
import { ticketRankMenu } from "../quickrank/ticket-menu";
import {
	isClosingName,
	isTicketChannel,
	ticketName,
	topicOwner,
} from "./channel";
import { CREATOR_CANT_CLOSE, closeTicket } from "./close";
import { olderMentions, ticketText, welcomePost } from "./messages";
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

/** Posts the claim notice, "📝 @them is taking care of this ticket." (`texts.claimed`). */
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

/**
 * Why `userId` can't claim the ticket channel `name` (the Claim button and the 📝
 * reaction); undefined if they can.
 */
export function claimRefusal(
	config: TicketConfig,
	name: string,
	userId: UserId,
): string | undefined {
	if (!config.claiming) return "Claiming tickets is off on this server.";
	if (isClosingName(name)) return "This ticket is closing.";
	if (name === ticketName(userId)) return "You can't claim your own ticket.";
	return undefined;
}

export const claimButton = route({
	prefix: "TICKET_CLAIM",
	requires: { guild: true },
	parse: () => ({}),
	async handle(ctx) {
		const config = await loadTicketConfig(ctx.guild.id);
		const channel = ctx.guilds.channel(ctx.channelId);
		if (!isTicketChannel(config, channel)) return fail(NOT_A_TICKET);
		const refused = claimRefusal(config, channel?.name ?? "", ctx.user.id);
		if (refused) return fail(refused);
		await claimTicket(ctx, ctx.channelId, config, ctx.user);
		const owner = topicOwner(channel?.topic);
		if (!owner) return noAnswer;
		// {Name} in the welcome message is the creator's name: looked up only for it
		const name = config.welcome?.includes("{Name}")
			? (await ctx.discord.user(owner))?.username
			: undefined;
		const rank = await ticketRankMenu(ctx.guildT, ctx.guilds, ctx.guild.id);
		return update(
			welcomePost(
				config,
				{ id: owner, ...(name ? { name } : {}) },
				{
					controls: controlsRow(config),
					...(rank ? { rank: [rank] } : {}),
				},
				olderMentions(ctx),
				ctx.user.id,
			),
		);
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
