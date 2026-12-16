// REST goes through the edge (src/edge, INTERPUNCT_EDGE_SOCKET_DIR), which holds the token;
// the gateway events come from it too. The bot never talks to Discord directly. REST calls
// set their own allowed_mentions: a send that should ping says whom (plans/security.md).

import { logger } from "../observability/log";
import * as metrics from "../observability/bot-metrics";
import { Client as CoreClient } from "@discordjs/core";
import type { Core } from "../transport/core";
import { GuildState } from "../transport/guilds";
import { EdgeGateway } from "../transport/edge-gateway";
import { createRest } from "../transport/edge-rest";
import { DiscordRest } from "../transport/discord-rest";
import { INTENTS } from "../edge-protocol/protocol";

const log = logger("gateway");
const restLog = logger("rest");

export type Connection = {
	/** REST through the edge, by route (src/transport/discord-rest.ts) */
	rest: DiscordRest;
	gateway: EdgeGateway;
	/** @discordjs/core over the edge's events and REST (src/transport/core.ts) */
	core: Core;
	/** Our own guild/channel/role state (src/transport/guilds.ts), from the same events. */
	guildState: GuildState;
};

/**
 * The REST client, the gateway (not connected yet: connectGateway), @discordjs/core over
 * them and our guild state, with the metrics hooked in.
 */
export function createConnection(): Connection {
	const rest = createRest();
	const gateway = new EdgeGateway();

	// Metrics hook points (src/observability/bot-metrics.ts)
	gateway.on("dispatch", (packet) => {
		metrics.gatewayEvent(packet.t);
	});
	gateway.on("shardReady", () => metrics.gatewayConnection("ready"));
	gateway.on("resumed", () => metrics.gatewayConnection("resumed"));
	gateway.on("reconnecting", () => metrics.gatewayConnection("reconnecting"));
	gateway.on("disconnected", (id, code) => {
		metrics.gatewayConnection("disconnected");
		log.warn("disconnected", { shard: id, code });
	});
	rest.on("response", (req, res) => {
		metrics.restResponse(req.method, req.path, res.status);
	});
	rest.on("rateLimited", (rl) => {
		metrics.restRateLimited(rl.global);
		restLog.info("rate limited", {
			global: rl.global,
			route: metrics.routeTemplate(rl.route),
			wait_ms: rl.timeToReset,
		});
	});
	const core: Core = new CoreClient({ rest, gateway });
	return {
		rest: new DiscordRest(rest),
		gateway,
		core,
		guildState: new GuildState(core),
	};
}

/** Connect to the edge's gateway; the process exits if that fails. */
export function connectGateway(gateway: EdgeGateway): void {
	gateway
		.connect(INTENTS)
		.then(() =>
			log.info("connected through the edge", {
				shards: gateway.shardIds.join(","),
				shard_count: gateway.getShardCount(),
			}),
		)
		.catch((e: unknown) => {
			log.error("connecting through the edge failed", { err: e });
			process.exit(1);
		});
}
