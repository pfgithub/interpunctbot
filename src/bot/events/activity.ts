import {
	ActivityType,
	GatewayOpcodes,
	PresenceUpdateStatus,
} from "discord-api-types/v10";
import type { Bot } from "../app";
import { listingToken } from "../../config";
import { totalGuildCount } from "../../observability/stats-ipc";
import { logger } from "../../observability/log";
import { env } from "../../env";

const log = logger("activity");

/** Set the bot's status (the server count) and post the count to the bot listings. */
export async function updateActivity({
	gateway,
	guildState,
}: Pick<Bot, "gateway" | "guildState">): Promise<void> {
	log.debug("posting");
	const botId = guildState.botUserId;
	if (botId) {
		const count = await totalGuildCount();
		for (const shard of gateway.shardIds)
			gateway.send(shard, {
				op: GatewayOpcodes.PresenceUpdate,
				d: {
					activities: [
						{
							type: ActivityType.Watching,
							name:
								count === undefined
									? "ip!help on a bunch of servers"
									: `ip!help on ${count} servers`,
							url: "https://interpunct.info/",
						},
					],
					afk: false,
					since: null,
					status: env.production
						? PresenceUpdateStatus.Online
						: PresenceUpdateStatus.Idle,
				},
			});
		const dbgToken = listingToken("discord.bots.gg");
		if (count !== undefined && dbgToken) {
			const fres = await fetch(
				"https://discord.bots.gg/api/v1/bots/" + botId + "/stats",
				{
					method: "POST",
					headers: {
						Accept: "application/json",
						"Content-Type": "application/json",
						Authorization: dbgToken,
					},
					// the total across every bot process (totalGuildCount)
					body: JSON.stringify({ guildCount: count }),
				},
			);
			log.info("server count posted", {
				site: "discord.bots.gg",
				status: fres.status,
			});
		}
		const tggToken = listingToken("top.gg");
		if (count !== undefined && tggToken) {
			const fres = await fetch(
				"https://top.gg/api/bots/" + botId + "/stats",
				{
					method: "POST",
					headers: {
						Accept: "application/json",
						"Content-Type": "application/json",
						Authorization: tggToken,
					},
					body: JSON.stringify({
						server_count: count,
					}),
				},
			);
			log.info("server count posted", {
				site: "top.gg",
				status: fres.status,
			});
		}
	}
	log.debug("posted");
}
