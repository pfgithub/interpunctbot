import {
	ActivityType,
	GatewayOpcodes,
	PresenceUpdateStatus,
} from "discord-api-types/v10";
import type { Bot } from "./app";
import { listingToken, type ListingSite } from "../config";
import { logger } from "../observability/log";
import { env } from "../env";
import { catalogFor } from "./catalogs";
import { plainOf } from "./framework";
import { recordStatusTree } from "../transport/text-trees";

const log = logger("activity");

/** The bot listings that show the server count: where to post it and in what shape. */
const LISTINGS: {
	site: ListingSite;
	url: (botId: string) => string;
	body: (count: number) => unknown;
}[] = [
	{
		site: "discord.bots.gg",
		url: (botId) =>
			"https://discord.bots.gg/api/v1/bots/" + botId + "/stats",
		body: (count) => ({ guildCount: count }),
	},
	{
		site: "top.gg",
		url: (botId) => "https://top.gg/api/bots/" + botId + "/stats",
		body: (count) => ({ server_count: count }),
	},
];

/**
 * Posts the server count (the total across every bot process) to one listing, if it has a
 * token. A failure is logged; the other listings are posted all the same.
 */
async function postCount(
	listing: (typeof LISTINGS)[number],
	botId: string,
	count: number,
): Promise<void> {
	const token = listingToken(listing.site);
	if (!token) return;
	let response: Response;
	try {
		response = await fetch(listing.url(botId), {
			method: "POST",
			headers: {
				Accept: "application/json",
				"Content-Type": "application/json",
				Authorization: token,
			},
			body: JSON.stringify(listing.body(count)),
		});
	} catch (err) {
		log.warn("posting the server count failed", {
			site: listing.site,
			err,
		});
		return;
	}
	if (response.ok)
		log.info("server count posted", {
			site: listing.site,
			status: response.status,
		});
	else
		log.warn("server count refused", {
			site: listing.site,
			status: response.status,
		});
}

/** Set the bot's status (the server count) and post the count to the bot listings. */
export async function updateActivity({
	gateway,
	guildState,
	processStats,
}: Pick<Bot, "gateway" | "guildState" | "processStats">): Promise<void> {
	log.debug("posting");
	const botId = guildState.botUserId;
	if (botId) {
		const count = await processStats.totalGuildCount();
		// everyone sees it: the default locale's
		const status = catalogFor(undefined).framework.activity(count);
		const name = plainOf(status);
		recordStatusTree(name, status.node);
		for (const shard of gateway.shardIds)
			gateway.send(shard, {
				op: GatewayOpcodes.PresenceUpdate,
				d: {
					activities: [
						{
							type: ActivityType.Watching,
							name,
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
		for (const listing of LISTINGS) await postCount(listing, botId, count);
	}
	log.debug("posted");
}
