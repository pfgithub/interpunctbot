// Notices in the old `ticket logs` channel: servers that set one up before the logs were
// discontinued keep getting "Created ticket" and "Closed by …" there. No command sets it
// any more.

import { ChannelType } from "discord-api-types/v10";
import { log } from "../../../observability/log";
import { embed, message, raw, type BackgroundCtx } from "../../framework";
import type { TicketConfig } from "./storage";

const COLORS = { green: 3066993, red: 15158332 };

/** Best effort: a logs channel the bot can't post in must not stop a ticket opening or closing. */
export async function logNotice(
	ctx: Pick<BackgroundCtx, "guild" | "guilds" | "discord">,
	config: TicketConfig,
	ticketOwnerId: string,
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
		const user = await ctx.discord
			.user(ticketOwnerId)
			.catch(() => undefined);
		const author = user
			? {
					name: user.username + "#" + (user.discriminator ?? "0"),
					iconUrl: user.avatarUrl && user.avatarUrl + "?size=32",
				}
			: { name: "id: " + ticketOwnerId };
		await ctx.discord.send(logsId, {
			...message(raw(`<@${ticketOwnerId}>'s ticket`)),
			embeds: [
				embed({ author, color: COLORS[color], description: raw(text) }),
			],
		});
	} catch (e) {
		log.warn("ticket: could not post in the old logs channel", { err: e });
	}
}
