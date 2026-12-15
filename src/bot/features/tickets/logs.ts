// Notices in a server's logs channel (`logsChannel`, which no command sets): "Created
// ticket" and "Closed by …", with the ticket's creator.

import type { UserId } from "../../../lib/snowflake";
import { ChannelType } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { embed, message, raw, type BackgroundCtx } from "../../framework";
import type { TicketConfig } from "./storage";

const log = logger("tickets");

const COLORS = { green: 3066993, red: 15158332 };

/** "<@id>'s ticket", or "A ticket with no owner" when its topic names no one. */
export function whoseTicket(owner: string | undefined): string {
	return owner ? `<@${owner}>'s ticket` : "A ticket with no owner";
}

/** Best effort: a logs channel the bot can't post in must not stop a ticket opening or closing. */
export async function logNotice(
	ctx: Pick<BackgroundCtx, "guild" | "guilds" | "discord">,
	config: TicketConfig,
	ticketOwnerId: UserId | undefined,
	text: string,
	color: keyof typeof COLORS,
): Promise<void> {
	const logsId = config.logsChannel;
	if (!logsId) return;
	try {
		// a stored event may run in a process that doesn't hold the guild: then over REST
		const channel =
			ctx.guilds.channel(logsId) ??
			(await ctx.discord.fetchChannel(logsId));
		// a channel of this server only, whatever the setting holds
		if (
			channel?.guildId !== ctx.guild.id ||
			channel.type !== (ChannelType.GuildText as number)
		)
			return;
		const user = ticketOwnerId
			? await ctx.discord.user(ticketOwnerId).catch(() => undefined)
			: undefined;
		const author = user
			? {
					// a legacy tag keeps its #1234; a unique username has the discriminator "0"
					name:
						user.discriminator && user.discriminator !== "0"
							? `${user.username}#${user.discriminator}`
							: user.username,
					iconUrl: user.avatarUrl && user.avatarUrl + "?size=32",
				}
			: { name: ticketOwnerId ? "id: " + ticketOwnerId : "no owner" };
		await ctx.discord.send(logsId, {
			...message(raw(whoseTicket(ticketOwnerId))),
			embeds: [
				embed({ author, color: COLORS[color], description: raw(text) }),
			],
		});
	} catch (e) {
		log.warn("posting in the logs channel failed", { err: e });
	}
}
