// The edge's gateway relay: the edge runs the Discord gateway shards (@discordjs/ws, with
// the token) and relays them to bot processes over a unix socket (gateway.sock).
//
// The protocol is in src/edge-protocol/protocol.ts; each bot process's connection is a
// BotConnection (./bot-connection.ts).
// When the bot disconnects, its shards are closed (the next bot identifies afresh, as after
// a restart of the whole bot). The shard count comes from GET /gateway/bot once per edge process
// (INTERPUNCT_TOTAL_SHARDS overrides), so every bot process gets the same one; the same call,
// every 10 minutes and after shards connect, gives the identify budget for the metrics.
// The relayed dispatches also feed the guild counts (./guild-counter.ts) and, for interactions,
// the latency tracker (./interactions.ts).

import net from "net";
import { REST } from "@discordjs/rest";
import type { IIdentifyThrottler, WebSocketManager } from "@discordjs/ws";
import * as metrics from "./edge-metrics";
import { GuildCounter } from "./guild-counter";
import { InteractionTracker } from "./interactions";
import { RateWindows } from "./rate-windows";
import { logger, type Logger } from "../observability/log";
import type { RESTGetAPIGatewayBotResult } from "discord-api-types/v10";
import { testEvent } from "../observability/test-events";
import { MINUTE, SECOND } from "../lib/time-units";
import { env } from "../env";
import { every } from "../lib/every";
import { BotConnection, type Relay } from "./bot-connection";

export type GatewayRelayOptions = {
	token: string;
	/** e.g. https://discord.com/api */
	upstream: string;
	totalShards?: number;
	log?: Logger;
	/** Shared with the REST proxy, which sees the responses (interaction latency). */
	interactions?: InteractionTracker;
};

/** How often the identify budget (session_start_limit) is read from GET /gateway/bot. */
const SESSION_BUDGET_REFRESH_MS = 10 * MINUTE;

/** Discord's rule: each bucket (shard id % max_concurrency) identifies once per 5 s. */
const IDENTIFY_INTERVAL_MS = 5 * SECOND;

/**
 * Lets one identify of each bucket through every `intervalMs`, in the order they ask
 * (@discordjs/ws's SimpleIdentifyThrottler, with the interval given).
 */
export class IdentifyThrottler implements IIdentifyThrottler {
	/** Each bucket's queue (the last identify's turn) and when its next may go. */
	private readonly buckets = new Map<
		number,
		{ turn: Promise<void>; nextAt: number }
	>();
	constructor(
		private readonly maxConcurrency: number,
		private readonly intervalMs: number,
	) {}

	waitForIdentify(shardId: number, signal: AbortSignal): Promise<void> {
		const key = shardId % this.maxConcurrency;
		let bucket = this.buckets.get(key);
		if (!bucket) {
			bucket = { turn: Promise.resolve(), nextAt: 0 };
			this.buckets.set(key, bucket);
		}
		const b = bucket;
		const mine = b.turn.then(async () => {
			signal.throwIfAborted();
			const wait = b.nextAt - Date.now();
			// a little jitter, so shards that wait together don't identify in lockstep
			if (wait > 0)
				await sleepUnlessAborted(
					wait + Math.random() * 0.3 * this.intervalMs,
					signal,
				);
			b.nextAt = Date.now() + this.intervalMs;
		});
		// an aborted identify gives up its turn; the next one still waits for the interval
		b.turn = mine.catch(() => undefined);
		return mine;
	}
}

function sleepUnlessAborted(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		const done = () => {
			clearTimeout(t);
			signal.removeEventListener("abort", aborted);
		};
		const aborted = () => {
			done();
			reject(
				signal.reason instanceof Error
					? signal.reason
					: new Error("identify aborted"),
			);
		};
		const t = setTimeout(() => {
			done();
			resolve();
		}, ms);
		signal.addEventListener("abort", aborted, { once: true });
	});
}

/**
 * The identify throttler for WebSocketManager's `buildIdentifyThrottler`, one for every
 * manager it is given to, made from the first manager's gateway information.
 */
export function sharedIdentifyThrottler(): (
	manager: Pick<WebSocketManager, "fetchGatewayInformation">,
) => Promise<IIdentifyThrottler> {
	let throttler: Promise<IIdentifyThrottler> | undefined;
	return (manager) => {
		if (throttler) return throttler;
		const made = (async () => {
			const info = await manager.fetchGatewayInformation();
			return new IdentifyThrottler(
				info.session_start_limit.max_concurrency,
				env.testIdentifyIntervalMs ?? IDENTIFY_INTERVAL_MS,
			);
		})();
		// a failed answer isn't kept: the next identify asks Discord again
		made.catch(() => {
			if (throttler === made) throttler = undefined;
		});
		return (throttler = made);
	};
}

export function createGatewayRelay(opts: GatewayRelayOptions): {
	server: net.Server;
} {
	const log = opts.log ?? logger("edge gateway");
	let connections = 0;
	const rest = new REST({ api: opts.upstream }).setToken(opts.token);
	const interactions = opts.interactions ?? new InteractionTracker();
	const guilds = new GuildCounter();
	/** GET /gateway/bot, recording the identify budget for the metrics (and its alert). */
	const loadGatewayBot = async (): Promise<RESTGetAPIGatewayBotResult> => {
		const info = (await rest.get(
			"/gateway/bot",
		)) as RESTGetAPIGatewayBotResult;
		const limit = info.session_start_limit;
		metrics.sessionStartRemaining.set({}, limit.remaining);
		metrics.sessionStartTotal.set({}, limit.total);
		metrics.sessionStartReset.set(
			{},
			Math.round((Date.now() + limit.reset_after) / 1000),
		);
		return info;
	};
	const refreshSessionBudget = () => {
		loadGatewayBot().catch((e: unknown) =>
			log.warn("reading the identify budget failed", { err: e }),
		);
	};
	// member requests (op 8) per guild
	const memberRequests = new RateWindows();
	const stopTimers = [
		every(SESSION_BUDGET_REFRESH_MS, refreshSessionBudget),
		every(MINUTE, () => {
			interactions.sweep();
			memberRequests.sweep(MINUTE, Date.now());
		}),
	];
	let shardCount: Promise<number> | undefined;
	/** The shard count, asked once per edge process (or INTERPUNCT_TOTAL_SHARDS). */
	const loadShardCount = (): Promise<number> => {
		if (shardCount) return shardCount;
		const asked = (async () => {
			if (opts.totalShards) {
				refreshSessionBudget();
				return opts.totalShards;
			}
			const info = await loadGatewayBot();
			log.info("Discord recommends a shard count", {
				shards: info.shards,
			});
			return info.shards;
		})();
		// a failed answer isn't kept: the next hello asks Discord again
		asked.catch(() => {
			if (shardCount === asked) shardCount = undefined;
		});
		return (shardCount = asked);
	};
	const relay: Relay = {
		log,
		token: opts.token,
		rest,
		interactions,
		guilds,
		owned: new Set<number>(),
		memberRequests,
		loadShardCount,
		refreshSessionBudget,
		identifyThrottler: sharedIdentifyThrottler(),
		refuse: (reason) => {
			log.warn("refused a bot message", { reason });
			testEvent({ event: "edgeRefused", where: "gateway", reason });
			metrics.refusedGateway();
		},
		countConnection: (change) => {
			connections += change;
			metrics.botConnections.set({}, connections);
		},
	};
	const server = net.createServer((sock) => {
		new BotConnection(sock, relay);
	});
	server.on("close", () => {
		for (const stop of stopTimers) stop();
		guilds.close();
	});
	return { server };
}
