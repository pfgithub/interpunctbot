// Whose ticket a channel is, for other features (quickrank ranks the ticket's creator from
// its rank menu, or when a rank emoji goes on the bot's message in a ticket).

import type { Ctx } from "../../framework";
import { topicOwner } from "./channel";
import { loadTicketConfig } from "./storage";
import type { ChannelId, UserId } from "../../../lib/snowflake";

/**
 * The creator of the ticket in `channelId`: a channel of the ticket category whose topic
 * mentions them. undefined if it isn't a ticket.
 */
export async function ticketOwner(
	ctx: Pick<Ctx, "guild" | "guilds">,
	channelId: ChannelId,
): Promise<UserId | undefined> {
	if (!ctx.guild) return undefined;
	const { category } = await loadTicketConfig(ctx.guild.id);
	const channel = ctx.guilds.channel(channelId);
	if (!category || channel?.categoryId !== category) return undefined;
	return topicOwner(channel.topic);
}
