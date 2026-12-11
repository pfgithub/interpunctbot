// Whose ticket a channel is, for other features (quickrank ranks the ticket's creator when
// a rank emoji goes on the bot's message in a ticket).

import type { Ctx } from "../../framework";
import { topicOwner } from "./close";
import { ticketConfig } from "./storage";

/**
 * The creator of the ticket in `channelId`: a channel of the ticket category whose topic
 * mentions them. undefined if it isn't a ticket.
 */
export async function ticketOwner(
	ctx: Pick<Ctx, "guild" | "guilds">,
	channelId: string,
): Promise<string | undefined> {
	if (!ctx.guild) return undefined;
	const { category } = (await ticketConfig(ctx.guild.id)).main;
	const channel = ctx.guilds.channel(channelId);
	if (!category || channel?.categoryId !== category) return undefined;
	const owner = topicOwner(channel.topic);
	return owner === "ERNOID" ? undefined : owner;
}
