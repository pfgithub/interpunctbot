// The edge's gateway relay: the edge runs the Discord gateway shards (@discordjs/ws, with
// the token) and relays them to bot processes over a unix socket (gateway.sock).
//
// The protocol is in src/edge-protocol/protocol.ts.
// When the bot disconnects, its shards are closed (the next bot identifies afresh, as after
// a restart of the whole bot). The shard count comes from GET /gateway/bot once per edge process
// (INTERPUNCT_TOTAL_SHARDS overrides), so every bot process gets the same one; the same call,
// every 10 minutes and after shards connect, gives the identify budget for the metrics.
// The relayed dispatches also feed the guild counts (./guild-counter.ts) and, for interactions,
// the latency tracker (./interactions.ts).

import net from "net";
import { REST } from "@discordjs/rest";
import {
	WebSocketManager,
	WebSocketShardEvents,
	SimpleIdentifyThrottler,
	type IIdentifyThrottler,
} from "@discordjs/ws";
import * as metrics from "./edge-metrics";
import { INTENTS, type EdgeToBot } from "../edge-protocol/protocol";
import { GuildCounter } from "./guild-counter";
import { InteractionTracker } from "./interactions";
import { RateWindows } from "./rate-windows";
import { logger, type Logger } from "../observability/log";
import { checkMemberRequest, checkPresence } from "./payload-checks";
import {
	GatewayDispatchEvents,
	GatewayOpcodes,
	type GatewayPresenceUpdateData,
	type RESTGetAPIGatewayBotResult,
} from "discord-api-types/v10";
import { testEvent } from "../observability/test-events";
import { MINUTE } from "../lib/time-units";
import { every } from "../lib/every";

/** The longest line a bot process may send. */
const MAX_LINE = 1024 * 1024;

/** Member requests (op 8) a bot process may send per guild per minute. */
const MEMBER_REQUESTS_PER_MINUTE = 5;

/** Websocket error codes of a failed connection, which the shard retries without relaying an error. */
const NETWORK_ERROR_CODES = new Set([
	"ECONNRESET",
	"ECONNREFUSED",
	"ETIMEDOUT",
	"EAI_AGAIN",
]);

/** A message from a bot process (BotToEdge in src/edge-protocol/protocol.ts). Another process wrote it: `handle` checks each field. */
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
	log?: Logger;
	/** Shared with the REST proxy, which sees the responses (interaction latency). */
	interactions?: InteractionTracker;
};

/** How often the identify budget (session_start_limit) is read from GET /gateway/bot. */
const SESSION_BUDGET_REFRESH_MS = 10 * MINUTE;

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

/** What every bot connection of one relay shares (createGatewayRelay builds it). */
type Relay = {
	log: Logger;
	token: string;
	rest: REST;
	interactions: InteractionTracker;
	guilds: GuildCounter;
	/** shard ids that a connected bot owns */
	owned: Set<number>;
	/** member requests (op 8) per guild */
	memberRequests: RateWindows;
	/** The shard count, asked once per edge process (or INTERPUNCT_TOTAL_SHARDS). */
	loadShardCount: () => Promise<number>;
	refreshSessionBudget: () => void;
	/** one identify queue for every bot process (max_concurrency is per bot, not per connection) */
	identifyThrottler: ReturnType<typeof sharedIdentifyThrottler>;
	/** A bot message the relay won't pass on: logged and counted, the connection stays. */
	refuse: (reason: string) => void;
	/** A bot process connected (1) or left (-1). */
	countConnection: (change: 1 | -1) => void;
};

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

/**
 * One bot process's connection to the relay: its hello, its shards and their events, and
 * what it sends them, until it disconnects (which closes its shards).
 */
class BotConnection {
	private manager: WebSocketManager | undefined;
	private shardIds: number[] = [];
	private intents = 0;
	/** set when a hello or a start begins, before it awaits anything, so a second is refused */
	private greeted = false;
	private starting = false;
	private closed = false;
	// Backpressure: when the bot falls behind (a burst of GUILD_CREATEs at identify), stop
	// reading the shards' sockets until it catches up, so the burst waits in the kernel's
	// TCP buffers (as it did when the bot ran the shards) instead of this process's memory.
	private paused = false;
	private buf = "";

	constructor(
		private readonly sock: net.Socket,
		private readonly relay: Relay,
	) {
		relay.countConnection(1);
		sock.setEncoding("utf8");
		sock.on("data", (chunk: string) => this.received(chunk));
		sock.on("error", () => sock.destroy());
		sock.on("close", () => this.closedByBot());
	}

	/** Sends the bot process a message, pausing the shards while its socket is full. */
	private readonly write = (msg: EdgeToBot): void => {
		if (this.closed) return;
		const { sock, manager } = this;
		if (
			!sock.write(JSON.stringify(msg) + "\n") &&
			!this.paused &&
			manager
		) {
			this.paused = true;
			metrics.backpressurePauses.inc();
			setShardsPaused(manager, true);
			sock.once("drain", () => {
				this.paused = false;
				if (this.manager) setShardsPaused(this.manager, false);
			});
		}
	};

	/** Whether the process left, or its connection was closed for breaking the protocol. */
	private gone(): boolean {
		return this.closed || this.sock.destroyed;
	}

	/** Closes a connection that broke the protocol. */
	private fail(why: string): void {
		this.relay.log.warn("closed a broken bot connection", { reason: why });
		testEvent({ event: "edgeClosedBotConnection", reason: why });
		metrics.refusedGateway();
		this.sock.destroy();
	}

	/** Newline-delimited JSON: each whole line is a message. */
	private received(chunk: string): void {
		this.buf += chunk;
		if (this.buf.length > MAX_LINE && !this.buf.includes("\n"))
			return this.fail("line too long");
		let nl: number;
		while ((nl = this.buf.indexOf("\n")) >= 0) {
			const line = this.buf.slice(0, nl);
			this.buf = this.buf.slice(nl + 1);
			let msg: unknown;
			try {
				msg = JSON.parse(line);
			} catch {
				return this.fail("bad json");
			}
			// a message's checks throw here, before an earlier message's awaits resume:
			// a connection that broke the protocol is closed before it starts anything
			let done: Promise<void>;
			try {
				done = this.handle(msg);
			} catch (e) {
				return this.fail(reasonOf(e));
			}
			done.catch((e: unknown) => this.fail(reasonOf(e)));
		}
	}

	/** The bot process left: its shards are freed and closed. */
	private closedByBot(): void {
		const { relay, shardIds } = this;
		this.closed = true;
		relay.countConnection(-1);
		for (const id of shardIds) {
			metrics.shardReady.set({ shard: String(id) }, 0);
			relay.guilds.forgetShard(id);
			relay.owned.delete(id);
		}
		const manager = this.manager;
		if (!manager) return;
		relay.log.info("bot process left, closing its shards", {
			shards: shardIds.join(","),
		});
		testEvent({ event: "edgeBotLeft", shards: shardIds });
		Promise.resolve(
			manager.destroy({ code: 1000, reason: "bot process disconnected" }),
		).catch((e: unknown) =>
			relay.log.warn("closing the shards failed", { err: e }),
		);
		this.manager = undefined;
	}

	/** Checks a message and throws if it breaks the protocol; the promise is its work. */
	private handle(raw: unknown): Promise<void> {
		if (typeof raw !== "object" || raw == null)
			throw new Error("bad message");
		const msg = raw as BotMessage;
		if (msg.t === "hello") return this.hello(msg);
		if (msg.t === "start") return this.start(msg);
		if (msg.t === "send") return this.send(msg);
		throw new Error("unknown message");
	}

	/** Gives the process its shards: those with id % processes == its index. */
	private hello(msg: BotMessage): Promise<void> {
		if (this.greeted) throw new Error("hello twice");
		this.greeted = true;
		const { process: index, processes } = msg;
		if (
			!isInteger(processes) ||
			!isInteger(index) ||
			processes < 1 ||
			index < 0 ||
			index >= processes
		)
			throw new Error("bad process index");
		if (!isInteger(msg.intents) || (msg.intents & ~INTENTS) !== 0)
			throw new Error("intents not allowed");
		this.intents = msg.intents;
		return this.assignShards(index, processes);
	}

	private async assignShards(
		index: number,
		processes: number,
	): Promise<void> {
		const count = await this.relay.loadShardCount();
		// the process may have left while Discord answered; it must not claim shards then
		if (this.gone()) return;
		const ids = [...Array(count).keys()].filter(
			(id) => id % processes === index,
		);
		// more processes than shards: this one would have nothing to start
		if (!ids.length)
			throw new Error(
				`no shards for process ${index} of ${processes} (${count} shard(s))`,
			);
		const { owned } = this.relay;
		const taken = ids.filter((id) => owned.has(id));
		if (taken.length)
			throw new Error(
				`shard(s) ${taken.join(",")} already have a bot process`,
			);
		for (const id of ids) owned.add(id);
		this.shardIds = ids;
		this.write({ t: "hello", shardCount: count, shardIds: ids });
	}

	/** Connects the process's shards and relays their events. */
	private start(msg: BotMessage): Promise<void> {
		const { shardIds } = this;
		if (!shardIds.length || this.starting)
			throw new Error("start out of order");
		this.starting = true;
		let presence: GatewayPresenceUpdateData | null = null;
		if (msg.presence != null) {
			const checked = checkPresence(msg.presence);
			if (!checked.ok) throw new Error(checked.reason);
			presence = checked.value;
		}
		return this.connectShards(presence);
	}

	private async connectShards(
		presence: GatewayPresenceUpdateData | null,
	): Promise<void> {
		const { relay, shardIds } = this;
		const count = await relay.loadShardCount();
		// the process may have left (or broken the protocol) while Discord answered: its
		// shards stay unconnected
		if (this.gone()) return;
		const m = new WebSocketManager({
			token: relay.token,
			intents: this.intents,
			rest: relay.rest,
			shardCount: count,
			shardIds,
			initialPresence: presence,
			buildIdentifyThrottler: relay.identifyThrottler,
		});
		this.manager = m;
		relayShardEvents(m, relay, this.write);
		relay.log.info("starting shards", {
			shards: shardIds.join(","),
			of: count,
		});
		await m.connect();
		// the identifies just used come off the budget
		relay.refreshSessionBudget();
		// it left while the shards connected: closing them then may not have stopped one
		// still waiting to identify
		if (this.gone()) {
			await m.destroy({ code: 1000, reason: "bot process disconnected" });
			return;
		}
		this.write({ t: "started" });
	}

	/** Passes a presence update or a member request on to one of the process's shards. */
	private async send(msg: BotMessage): Promise<void> {
		const { relay, manager } = this;
		const shard = msg.shard;
		if (!manager || !isInteger(shard) || !this.shardIds.includes(shard))
			throw new Error("send to a shard this bot doesn't have");
		if (typeof msg.d !== "object" || msg.d == null)
			throw new Error("bad payload");
		// every field of d is checked (./payload-checks.ts); only the checked copy is sent
		const payload = msg.d as { op?: unknown; d?: unknown };
		if (payload.op === GatewayOpcodes.PresenceUpdate) {
			const presence = checkPresence(payload.d);
			if (!presence.ok) return relay.refuse(presence.reason);
			await manager.send(shard, {
				op: GatewayOpcodes.PresenceUpdate,
				d: presence.value,
			});
		} else if (payload.op === GatewayOpcodes.RequestGuildMembers) {
			const request = checkMemberRequest(payload.d);
			if (!request.ok) return relay.refuse(request.reason);
			const allowed = relay.memberRequests.take(
				request.value.guild_id,
				MEMBER_REQUESTS_PER_MINUTE,
				MINUTE,
				Date.now(),
			);
			if (!allowed) return relay.refuse("member request cap");
			await manager.send(shard, {
				op: GatewayOpcodes.RequestGuildMembers,
				d: request.value,
			});
		} else {
			relay.refuse("opcode " + Number(payload.op));
		}
	}
}

/** Why a message was refused: its error's message. */
function reasonOf(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

/** Relays the shards' events to the bot process, and counts them in the metrics. */
function relayShardEvents(
	m: WebSocketManager,
	relay: Relay,
	write: (msg: EdgeToBot) => void,
): void {
	m.on(WebSocketShardEvents.Dispatch, (data, shardId) => {
		relay.guilds.dispatch(shardId, data.t, data.d);
		if (data.t === GatewayDispatchEvents.InteractionCreate)
			relay.interactions.received(data.d);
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
		relay.log.info("shard closed", { shard: shardId, code });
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
			metrics.shardPing.set({ shard: String(shardId) }, latency / 1000);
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
		relay.log.warn("shard error", { shard: shardId, err: error });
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
		if (typeof code === "string" && NETWORK_ERROR_CODES.has(code)) return;
		relayError(error, shardId);
	});
}
