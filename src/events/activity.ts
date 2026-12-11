import * as Discord from "discord.js";
import client from "../../bot";
import { listingToken } from "../config";
import { getGuilds } from "../ShardHelper";
import { log } from "../log";
import { production } from "../lib/errors";

async function updateActivity() {
	log.debug("posting activity");
	if (client.user) {
		const count = await getGuilds(client);
		client.user.setPresence({
			activities: [
				{
					name:
						count === -1
							? "ip!help on a bunch of servers"
							: `ip!help on ${count} servers`,
					type: Discord.ActivityType.Watching,
					url: "https://interpunct.info/",
				},
			],
			status: production ? "online" : "idle",
		});
		const dbgToken = listingToken("discord.bots.gg");
		if (count !== -1 && dbgToken) {
			const fres = await fetch(
				"https://discord.bots.gg/api/v1/bots/" +
					client.user.id +
					"/stats",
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
				"https://top.gg/api/bots/" + client.user.id + "/stats",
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
