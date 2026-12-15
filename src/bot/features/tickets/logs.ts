// Notices in the old `ticket logs` channel: servers that set one up before the logs were
// discontinued keep getting "Created ticket" and "Closed by …" there. No command sets it
// any more.

import { ChannelType } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import { embed, message, raw, type BackgroundCtx } from "../../framework";
import type { TicketConfig } from "./storage";

const log = logger("tickets");

const COLORS = { green: 3066993, red: 15158332 };

/** Best effort: a logs channel the bot can't post in must not stop a ticket opening or closing. */
/** "<@id>'s ticket", or "A ticket with no owner" when its topic names no one. */
export function whoseTicket(owner: string | undefined): string {
	return owner ? `<@${owner}>'s ticket` : "A ticket with no owner";
}

export async function logNotice(
	ctx: Pick<BackgroundCtx, "guild" | "guilds" | "discord">,
	config: TicketConfig,
	ticketOwnerId: string | undefined,
	text: string,
	color: keyof typeof COLORS,
): Promise<void> {
	const logsId = config.main.logs?.pretty;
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
					name: user.username + "#" + (user.discriminator ?? "0"),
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
		log.warn("posting in the old logs channel failed", { err: e });
	}
}
