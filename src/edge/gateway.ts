// The edge's gateway relay: the edge runs the Discord gateway shards (@discordjs/ws, with
// the token) and relays them to bot processes over a unix socket (gateway.sock).
//
// Protocol: newline-delimited JSON, one connection per bot process.
//   bot → edge  {"t":"hello","process":i,"processes":n,"intents":bits}
//   edge → bot  {"t":"hello","shardCount":N,"shardIds":[…]}   shards with id % n == i
//   bot → edge  {"t":"start","presence":{…}|null}             connect those shards
//   edge → bot  {"t":"started"}
//   edge → bot  {"t":"event","event":"dispatch"|"ready"|"hello"|"resumed"|"closed"|
//                "heartbeat"|"error","shard":id,…}             @discordjs/ws's shard events
//   bot → edge  {"t":"send","shard":id,"d":{op,d}}             only presence updates (op 3)
//                                                              and member requests (op 8)
// When the bot disconnects, its shards are closed (the next bot identifies afresh, like a
// restart today). The shard count comes from GET /gateway/bot once per edge process
// (INTERPUNCT_TOTAL_SHARDS overrides), so every bot process gets the same one; the same call,
// every 10 minutes and after shards connect, gives the identify budget for the metrics.
// The relayed dispatches also feed the guild counts (./guilds.ts) and, for interactions,
// the latency tracker (./interactions.ts).

import net from "net";
import { REST } from "@discordjs/rest";
import {
	WebSocketManager,
	WebSocketShardEvents,
	SimpleIdentifyThrottler,
	type IIdentifyThrottler,
} from "@discordjs/ws";
import * as metrics from "./metrics";
import { GuildCounter } from "./guilds";
import { InteractionTracker } from "./interactions";
import { log as logger } from "../observability/log";
import {
	GatewayDispatchEvents,
	GatewayIntentBits,
	GatewayOpcodes,
	type GatewayPresenceUpdateData,
	type GatewayRequestGuildMembersData,
} from "discord-api-types/v10";

/** The intents a bot may ask for: what src/bot/connection.ts uses. */
export const ALLOWED_INTENTS =
	GatewayIntentBits.Guilds |
	GatewayIntentBits.GuildMembers |
	GatewayIntentBits.GuildModeration |
	GatewayIntentBits.GuildExpressions |
	GatewayIntentBits.GuildMessages |
	GatewayIntentBits.GuildMessageReactions |
	GatewayIntentBits.DirectMessages |
	GatewayIntentBits.DirectMessageReactions |
	GatewayIntentBits.MessageContent;

const MAX_LINE = 1024 * 1024;

/** Websocket error codes of a failed connection, which the shard retries without relaying an error. */
const NETWORK_ERROR_CODES = new Set([
	"ECONNRESET",
	"ECONNREFUSED",
	"ETIMEDOUT",
	"EAI_AGAIN",
]);

/** A message from a bot process (the protocol above). Another process wrote it: `handle` checks each field. */
type BotMessage = {
	t?: unknown;
	process?: unknown;
	processes?: unknown;
	intents?: unknown;
	presence?: unknown;
	shard?: unknown;
	d?: unknown;
};

function isInteger(v: unknown): v is number {
	return Number.isInteger(v);
}

/**
 * Pauses or resumes reading every shard's websocket. @discordjs/ws has no API for this; it
 * reaches into its (pinned) internals and does nothing if they aren't what it expects.
 * The heartbeats keep going out; a pause longer than the heartbeat interval makes the shard
 * resume, like a bot that stalls.
 */
function setShardsPaused(manager: WebSocketManager, pause: boolean): void {
	const shards = (
		manager as unknown as {
			strategy?: { shards?: Map<number, { connection?: unknown }> };
		}
	).strategy?.shards;
	if (!shards || typeof shards.values !== "function") return;
	for (const shard of shards.values()) {
		const c = shard.connection as
			{ pause?: () => void; resume?: () => void } | null | undefined;
		if (pause) c?.pause?.();
		else c?.resume?.();
	}
}

export type GatewayRelayOptions = {
	token: string;
	/** e.g. https://discord.com/api */
	upstream: string;
	totalShards?: number;
	log?: (line: string) => void;
	/** Shared with the REST proxy, which sees the responses (interaction latency). */
	interactions?: InteractionTracker;
};

/** How often the identify budget (session_start_limit) is read from GET /gateway/bot. */
const SESSION_BUDGET_REFRESH_MS = 10 * 60_000;

type GatewayBot = {
	shards: number;
	session_start_limit: {
		total: number;
		remaining: number;
		reset_after: number;
		max_concurrency: number;
	};
};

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
			return new SimpleIdentifyThrottler(
				info.session_start_limit.max_concurrency,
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
	const log = opts.log ?? ((line) => logger.info(line));
	let connections = 0;
	const rest = new REST({ api: opts.upstream }).setToken(opts.token);
	const interactions = opts.interactions ?? new InteractionTracker();
	const guilds = new GuildCounter();
	/** GET /gateway/bot, recording the identify budget for the metrics (and its alert). */
	const fetchGatewayBot = async (): Promise<GatewayBot> => {
		const info = (await rest.get("/gateway/bot")) as GatewayBot;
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
		fetchGatewayBot().catch((e: unknown) =>
			log(
				"edge: could not read the identify budget: " +
					String(e && (e as Error).message),
			),
		);
	};
	const timers = [
		setInterval(refreshSessionBudget, SESSION_BUDGET_REFRESH_MS).unref(),
		setInterval(() => interactions.sweep(), 60_000).unref(),
	];
	let shardCount: Promise<number> | undefined;
	const getShardCount = (): Promise<number> => {
		if (shardCount) return shardCount;
		const asked = (async () => {
			if (opts.totalShards) {
				refreshSessionBudget();
				return opts.totalShards;
			}
			const info = await fetchGatewayBot();
			log(`edge: Discord recommends ${info.shards} shard(s)`);
			return info.shards;
		})();
		// a failed answer isn't kept: the next hello asks Discord again
		asked.catch(() => {
			if (shardCount === asked) shardCount = undefined;
		});
		return (shardCount = asked);
	};
	// one identify queue for every bot process (max_concurrency is per bot, not per connection)
	const getThrottler = sharedIdentifyThrottler();
	/** shard ids that a connected bot owns */
	const owned = new Set<number>();
	// member requests (op 8) per guild per minute
	const memberRequests = new Map<string, number[]>();

	const refuse = (reason: string) => {
		log("edge: refused gateway " + reason);
		metrics.refused.inc({ reason: "gateway" });
	};

	const server = net.createServer((sock) => {
		connections++;
		metrics.botConnections.set({}, connections);
		let manager: WebSocketManager | undefined;
		let shardIds: number[] = [];
		let intents = 0;
		let closed = false;
		// Backpressure: when the bot falls behind (a burst of GUILD_CREATEs at identify), stop
		// reading the shards' sockets until it catches up, so the burst waits in the kernel's
		// TCP buffers (as it did when the bot ran the shards) instead of this process's memory.
		let paused = false;
		const write = (msg: unknown) => {
			if (closed) return;
			if (!sock.write(JSON.stringify(msg) + "\n") && !paused && manager) {
				paused = true;
				metrics.backpressurePauses.inc();
				setShardsPaused(manager, true);
				sock.once("drain", () => {
					paused = false;
					if (manager) setShardsPaused(manager, false);
				});
			}
		};
		const fail = (why: string) => {
			log("edge: gateway client error: " + why);
			metrics.refused.inc({ reason: "gateway" });
			sock.destroy();
		};

		let buf = "";
		sock.setEncoding("utf8");
		sock.on("data", (chunk: string) => {
			buf += chunk;
			if (buf.length > MAX_LINE && !buf.includes("\n"))
				return fail("line too long");
			let nl: number;
			while ((nl = buf.indexOf("\n")) >= 0) {
				const line = buf.slice(0, nl);
				buf = buf.slice(nl + 1);
				let msg: unknown;
				try {
					msg = JSON.parse(line);
				} catch {
					return fail("bad json");
				}
				handle(msg).catch((e: unknown) =>
					fail(String(e && (e as Error).message)),
				);
			}
		});
		sock.on("error", () => sock.destroy());
		sock.on("close", () => {
			closed = true;
			connections--;
			metrics.botConnections.set({}, connections);
			for (const id of shardIds) {
				metrics.shardReady.set({ shard: String(id) }, 0);
				guilds.forgetShard(id);
				owned.delete(id);
			}
			if (manager) {
				log(
					`edge: bot process left, closing shard(s) ${shardIds.join(",")}`,
				);
				Promise.resolve(
					manager.destroy({
						code: 1000,
						reason: "bot process disconnected",
					}),
				).catch((e: unknown) =>
					log(
						"edge: closing the shards failed: " +
							String(e && (e as Error).message),
					),
				);
				manager = undefined;
			}
		});

		async function handle(raw: unknown): Promise<void> {
			if (typeof raw !== "object" || raw == null)
				throw new Error("bad message");
			const msg = raw as BotMessage;
			if (msg.t === "hello") {
				if (shardIds.length) throw new Error("hello twice");
				const n = msg.processes,
					i = msg.process;
				if (!isInteger(n) || !isInteger(i) || n < 1 || i < 0 || i >= n)
					throw new Error("bad process index");
				if (
					!isInteger(msg.intents) ||
					(msg.intents & ~ALLOWED_INTENTS) !== 0
				)
					throw new Error("intents not allowed");
				intents = msg.intents;
				const count = await getShardCount();
				// the process may have left while Discord answered; it must not claim shards then
				if (closed) return;
				const ids = [...Array(count).keys()].filter(
					(id) => id % n === i,
				);
				const taken = ids.filter((id) => owned.has(id));
				if (taken.length)
					throw new Error(
						`shard(s) ${taken.join(",")} already have a bot process`,
					);
				for (const id of ids) owned.add(id);
				shardIds = ids;
				write({ t: "hello", shardCount: count, shardIds: ids });
				return;
			}
			if (msg.t === "start") {
				if (!shardIds.length || manager)
					throw new Error("start out of order");
				const presence = (msg.presence ??
					null) as GatewayPresenceUpdateData | null;
				const count = await getShardCount();
				const m = new WebSocketManager({
					token: opts.token,
					intents,
					rest,
					shardCount: count,
					shardIds,
					initialPresence: presence,
					buildIdentifyThrottler: getThrottler,
				});
				manager = m;
				m.on(WebSocketShardEvents.Dispatch, (data, shardId) => {
					guilds.dispatch(shardId, data.t, data.d);
					if (data.t === GatewayDispatchEvents.InteractionCreate)
						interactions.received(data.d);
					write({
						t: "event",
						event: "dispatch",
						shard: shardId,
						data,
					});
				});
				m.on(WebSocketShardEvents.Ready, (data, shardId) => {
					metrics.shardReady.set({ shard: String(shardId) }, 1);
					metrics.shardEvents.inc({
						shard: String(shardId),
						event: "ready",
					});
					write({ t: "event", event: "ready", shard: shardId, data });
				});
				m.on(WebSocketShardEvents.Hello, (shardId) =>
					write({ t: "event", event: "hello", shard: shardId }),
				);
				m.on(WebSocketShardEvents.Resumed, (shardId) => {
					metrics.shardReady.set({ shard: String(shardId) }, 1);
					metrics.shardEvents.inc({
						shard: String(shardId),
						event: "resumed",
					});
					write({ t: "event", event: "resumed", shard: shardId });
				});
				m.on(WebSocketShardEvents.Closed, (code, shardId) => {
					metrics.shardReady.set({ shard: String(shardId) }, 0);
					metrics.shardEvents.inc({
						shard: String(shardId),
						event: "closed",
					});
					log(`edge: shard ${shardId} closed (${code})`);
					write({
						t: "event",
						event: "closed",
						shard: shardId,
						code,
					});
				});
				m.on(
					WebSocketShardEvents.HeartbeatComplete,
					({ latency, heartbeatAt, ackAt }, shardId) => {
						metrics.shardPing.set(
							{ shard: String(shardId) },
							latency / 1000,
						);
						write({
							t: "event",
							event: "heartbeat",
							shard: shardId,
							latency,
							heartbeatAt,
							ackAt,
						});
					},
				);
				const relayError = (error: Error, shardId: number) => {
					log(`edge: shard ${shardId} error: ${error.message}`);
					write({
						t: "event",
						event: "error",
						shard: shardId,
						message: error.message,
					});
				};
				m.on(WebSocketShardEvents.Error, relayError);
				// websocket errors: a network error only makes the shard reconnect (it isn't
				// relayed); any other is relayed like the shard's own errors
				m.on(WebSocketShardEvents.SocketError, (error, shardId) => {
					const code = (error as { code?: unknown }).code;
					if (
						typeof code === "string" &&
						NETWORK_ERROR_CODES.has(code)
					)
						return;
					relayError(error, shardId);
				});
				log(
					`edge: starting shard(s) ${shardIds.join(",")} of ${count}`,
				);
				await m.connect();
				// the identifies just used come off the budget
				refreshSessionBudget();
				write({ t: "started" });
				return;
			}
			if (msg.t === "send") {
				const shard = msg.shard;
				if (!manager || !isInteger(shard) || !shardIds.includes(shard))
					throw new Error("send to a shard this bot doesn't have");
				if (typeof msg.d !== "object" || msg.d == null)
					throw new Error("bad payload");
				// only op (and a member request's guild_id, for the cap) is checked; d goes to
				// Discord as the bot sent it, so it stays `unknown` until the send
				const payload = msg.d as { op?: unknown; d?: unknown };
				if (payload.op === GatewayOpcodes.PresenceUpdate) {
					await manager.send(shard, {
						op: GatewayOpcodes.PresenceUpdate,
						d: payload.d as GatewayPresenceUpdateData,
					});
				} else if (payload.op === GatewayOpcodes.RequestGuildMembers) {
					const d = payload.d;
					const guild = String(
						(d as { guild_id?: unknown } | null | undefined)
							?.guild_id,
					);
					const now = Date.now();
					const recent = (memberRequests.get(guild) ?? []).filter(
						(t) => now - t < 60_000,
					);
					if (recent.length >= 5) return refuse("member request cap");
					recent.push(now);
					memberRequests.set(guild, recent);
					if (memberRequests.size > 10_000) memberRequests.clear();
					await manager.send(shard, {
						op: GatewayOpcodes.RequestGuildMembers,
						d: d as GatewayRequestGuildMembersData,
					});
				} else {
					refuse("opcode " + Number(payload.op));
				}
				return;
			}
			throw new Error("unknown message");
		}
	});
	server.on("close", () => {
		for (const t of timers) clearInterval(t);
		guilds.close();
	});
	return { server };
}
