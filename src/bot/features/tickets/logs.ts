// The logs channel (`logsChannel`, set up before the /ticket panel; the panel can stop it):
// a line when a ticket opens, closes or is reopened. Mentions in it don't ping, and it's sent
// silently: nobody needs a notification for each.

import { ChannelType } from "discord-api-types/v10";
import { logger } from "../../../observability/log";
import {
	mention,
	message,
	type BackgroundCtx,
	type Catalog,
	type Text,
} from "../../framework";
import type { TicketConfig } from "./storage";

const log = logger("tickets");

/** "<@id>'s ticket", or "A ticket with no owner" when its topic names no one. */
export function whoseTicket(t: Catalog, owner: string | undefined): Text {
	return owner
		? t.tickets.logs.whose(mention({ user: owner, ping: false }))
		: t.tickets.logs.noOwner;
}

/** Best effort: a logs channel the bot can't post in must not stop a ticket opening or closing. */
export async function logNotice(
	ctx: Pick<BackgroundCtx, "guild" | "guilds" | "discord">,
	config: TicketConfig,
	text: Text,
): Promise<void> {
	const logsId = config.logsChannel;
	if (!logsId || config.logsStopped) return;
	try {
		// a stored event may run in a process that doesn't hold the guild: then over REST
		const channel =
			ctx.guilds.channel(logsId) ??
			(await ctx.discord.fetchChannel(logsId));
		// a channel of this server only, whatever the setting holds
		if (
			channel?.guildId !== ctx.guild.id ||
			channel.type !== ChannelType.GuildText
		)
			return;
		await ctx.discord.send(logsId, { ...message(text), silent: true });
	} catch (e) {
		log.warn("posting in the logs channel failed", { err: e });
	}
}
