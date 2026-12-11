import { promises as fs } from "fs";
import { GatewayIntentBits } from "discord-api-types/v10";
import { reportRestart } from "./src/bot/features/debug/restart";
import { initProcessStats } from "./src/processStats";
import { initializeTimedEvents } from "./src/lib/TimedEventsAt2";
import { statePath } from "./src/paths";
import { log } from "./src/log";
import * as metrics from "./src/metrics";
import {
	activeUserCount,
	noteActivity,
	startActiveUserPruning,
} from "./src/transport/active-users";
import { createCore } from "./src/transport/core";
import { GuildState } from "./src/transport/guilds";
import {
	EdgeGateway,
	createRest,
	isFirstProcess,
} from "./src/transport/edge-client";

// only what the bot uses; the edge refuses anything outside ALLOWED_INTENTS (src/edge/gateway.ts)
const intents =
	GatewayIntentBits.Guilds |
	GatewayIntentBits.GuildMembers | // privileged
	GatewayIntentBits.GuildModeration |
	GatewayIntentBits.GuildExpressions |
	GatewayIntentBits.GuildMessages |
	GatewayIntentBits.GuildMessageReactions |
	GatewayIntentBits.DirectMessages |
	GatewayIntentBits.DirectMessageReactions |
	GatewayIntentBits.MessageContent; // privileged

// REST goes through the edge (src/edge, INTERPUNCT_EDGE_SOCKET_DIR), which holds the token;
// the gateway events come from it too. The bot never talks to Discord directly. REST calls
// set their own allowed_mentions: a send that should ping says whom (plans/modernization.md,
// "Security").
const rest = createRest();
export const gateway = new EdgeGateway();

export const docsGenMode = process.argv.includes("--gen-docs");

log.info("Starting inter·punct bot");
if (docsGenMode) log.info("] Docs gen mode active");
if (!docsGenMode) {
	gateway
		.connect(intents)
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

// Metrics hook points (src/metrics.ts)
gateway.on("dispatch", (packet) => {
	metrics.gatewayEvent(packet.t);
	noteActivity(packet);
});
startActiveUserPruning();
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
	const refused = res.headers.get("x-interpunct-edge-refused");
	if (
		refused === "route" ||
		refused === "mention" ||
		refused === "rate" ||
		refused === "body"
	)
		metrics.proxyRefused(refused);
});
rest.on("rateLimited", (rl) => {
	metrics.restRateLimited(rl.global);
	log.info("REST rate limited", {
		global: rl.global,
		route: metrics.routeTemplate(rl.route),
		wait_ms: rl.timeToReset,
	});
});
metrics.setGatewayInfo(() => ({ ping: gateway.ping, ready: gateway.ready }));

// @discordjs/core over the edge's events and REST (src/transport/core.ts)
export const core = createCore(rest, gateway);
/** Our own guild/channel/role state (src/transport/guilds.ts), from the same events. */
export const guildState = new GuildState(core);

gateway.on("ready", () => {
	reportRestart(
		statePath(".restarting"),
		async (channel, message, content) => {
			await core.api.channels.editMessage(channel, message, { content });
		},
		Date.now(),
	).catch((e: unknown) =>
		log.warn("could not report the restart", { err: e }),
	);

	// one scheduler for the whole timed_events_at2 table (the events are REST calls, any shard can run them)
	initializeTimedEvents({ scheduler: isFirstProcess() });
});
// ip!stats across bot processes behind the edge (the launcher asks every process)
initProcessStats(() => ({
	ids: [...gateway.shardIds],
	guilds: guildState.size,
	users: activeUserCount(guildState.botUserId),
}));

// Liveness for the host's uptime check (NixOS module, INTERPUNCT_HEARTBEAT=1): every 30 s,
// touch $STATE/heartbeat/shard-<id> for each of this process's shards whose gateway
// connection is ready, and write the total shard count to $STATE/heartbeat/shard-count.
// A systemd timer pings the external monitor only if every shard's file is fresh.
if (process.env.INTERPUNCT_HEARTBEAT) {
	const beat = () => {
		const ready = gateway.readyShards();
		if (!ready.length) return;
		const now = String(Date.now());
		fs.mkdir(statePath("heartbeat"), { recursive: true })
			.then(() =>
				Promise.all([
					...ready.map((id) =>
						fs.writeFile(
							statePath("heartbeat", "shard-" + id),
							now,
							"utf-8",
						),
					),
					fs.writeFile(
						statePath("heartbeat", "shard-count"),
						String(gateway.shardCount),
						"utf-8",
					),
				]),
			)
			.catch((e: unknown) =>
				log.warn("heartbeat write failed", { err: e }),
			);
	};
	gateway.on("ready", beat);
	setInterval(beat, 30_000).unref();
}
