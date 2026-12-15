// Whose ticket a channel is, for other features (quickrank ranks the ticket's creator from
// its rank menu, or when a rank emoji goes on the bot's message in a ticket).

import type { Ctx } from "../../framework";
import { isTicketChannel, topicOwner } from "./channel";
import { loadTicketConfig } from "./storage";
import type { ChannelId, UserId } from "../../../lib/snowflake";

/**
 * The creator of the ticket in `channelId`: a ticket channel (isTicketChannel) whose topic
 * mentions them. undefined if it isn't a ticket.
 */
export async function ticketOwner(
	ctx: Pick<Ctx, "guild" | "guilds">,
	channelId: ChannelId,
): Promise<UserId | undefined> {
	if (!ctx.guild) return undefined;
	const config = await loadTicketConfig(ctx.guild.id);
	const channel = ctx.guilds.channel(channelId);
	if (!channel || !isTicketChannel(config, channel)) return undefined;
	return topicOwner(channel.topic);
}
