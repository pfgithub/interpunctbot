import { log } from "../observability/log";
import * as metrics from "../observability/metrics";
import { createCore, type Core } from "../transport/core";
import { GuildState } from "../transport/guilds";
import { EdgeGateway } from "../transport/edge-gateway";
import { createRest } from "../transport/edge-rest";
import { DiscordRest } from "../transport/discord-rest";
import { INTENTS, isRestRefusal, REFUSED_HEADER } from "../edge/protocol";

// REST goes through the edge (src/edge, INTERPUNCT_EDGE_SOCKET_DIR), which holds the token;
// the gateway events come from it too. The bot never talks to Discord directly. REST calls
// set their own allowed_mentions: a send that should ping says whom (plans/security.md).
export type Connection = {
	/** REST through the edge, by route (src/transport/discord-rest.ts) */
	rest: DiscordRest;
	gateway: EdgeGateway;
	/** @discordjs/core over the edge's events and REST (src/transport/core.ts) */
	core: Core;
	/** Our own guild/channel/role state (src/transport/guilds.ts), from the same events. */
	guildState: GuildState;
};

/** The REST client and gateway (not connected yet: connectGateway), with the metrics hooked in. */
export function createConnection(): Connection {
	const rest = createRest();
	const gateway = new EdgeGateway();

	// Metrics hook points (src/observability/metrics.ts)
	gateway.on("dispatch", (packet) => {
		metrics.gatewayEvent(packet.t);
	});
	gateway.on("shardReady", () => metrics.gatewayConnection("ready"));
	gateway.on("resumed", () => metrics.gatewayConnection("resumed"));
	gateway.on("reconnecting", () => metrics.gatewayConnection("reconnecting"));
	gateway.on("disconnected", (id, code) => {
		metrics.gatewayConnection("disconnected");
		log.warn("gateway disconnected", { shard_id: id, code });
	});
	rest.on("response", (req, res) => {
		metrics.restResponse(req.method, req.path, res.status);
		// the edge (src/edge/rest-proxy.ts) marks the requests its policy refused
		const refused = res.headers.get(REFUSED_HEADER);
		if (isRestRefusal(refused)) metrics.proxyRefused(refused);
	});
	rest.on("rateLimited", (rl) => {
		metrics.restRateLimited(rl.global);
		log.info("REST rate limited", {
			global: rl.global,
			route: metrics.routeTemplate(rl.route),
			wait_ms: rl.timeToReset,
		});
	});
	metrics.setGatewayInfo(() => ({
		ping: gateway.ping,
		ready: gateway.ready,
	}));

	const core = createCore(rest, gateway);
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
			log.info("Gateway through the edge", {
				shards: gateway.shardIds.join(","),
				shard_count: gateway.shardCount,
			}),
		)
		.catch((e: unknown) => {
			log.error("Could not connect through the edge", {
				error: String(e),
			});
			process.exit(1);
		});
}
