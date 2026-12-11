import {
	ActivityType,
	GatewayOpcodes,
	PresenceUpdateStatus,
} from "discord-api-types/v10";
import { gateway, guildState } from "../../bot";
import { listingToken } from "../config";
import { getGuilds } from "../ShardHelper";
import { log } from "../log";
import { production } from "../lib/errors";

async function updateActivity() {
	log.debug("posting activity");
	const botId = guildState.botUserId;
	if (botId) {
		const count = await getGuilds();
		for (const shard of gateway.shardIds)
			gateway.send(shard, {
				op: GatewayOpcodes.PresenceUpdate,
				d: {
					activities: [
						{
							type: ActivityType.Watching,
							name:
								count === -1
									? "ip!help on a bunch of servers"
									: `ip!help on ${count} servers`,
							url: "https://interpunct.info/",
						},
					],
					afk: false,
					since: null,
					status: production
						? PresenceUpdateStatus.Online
						: PresenceUpdateStatus.Idle,
				},
			});
		const dbgToken = listingToken("discord.bots.gg");
		if (count !== -1 && dbgToken) {
			const fres = await fetch(
				"https://discord.bots.gg/api/v1/bots/" + botId + "/stats",
				{
					method: "POST",
					headers: {
						Accept: "application/json",
						"Content-Type": "application/json",
						Authorization: dbgToken,
					},
					body: JSON.stringify({
						guildCount: count, //client.guilds.cache.size,
						// shardCount: client.shard ? client.shard.count : 1,
						// shardId: client.shard ? client.shard.ids[0] : 1,
					}),
					// ^ or, post {guildCount: count on this shard, shardCount: count, shardId: number}
				},
			);
			log.info("discord.bots.gg server count posted", {
				status: fres.status,
			});
		}
		const tggToken = listingToken("top.gg");
		if (count !== -1 && tggToken) {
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
			log.info("top.gg server count posted", { status: fres.status });
		}
	}
	log.debug("activity posted");
	// if(process.env.NODE_ENV !== "production") return; // only production should post
	// let options = {
	// 	url: `https://bots.discord.pw/api/bots/${config.bdpid}/stats`,
	// 	headers: {
	// 		Authorization: config["bots.discord.pw"]
	// 	},
	// 	json: {
	// 		server_count: count // eslint-disable-line camelcase
	// 	}
	// };
	// request.post(options, (er, res) => {});
}

export { updateActivity };
