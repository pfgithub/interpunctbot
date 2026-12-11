// The bot's side of the edge (src/edge), its only way to Discord: REST calls go to the edge's
// unix socket in INTERPUNCT_EDGE_SOCKET_DIR (the edge adds the token), and the gateway events
// come from the edge's shards. The bot process never has the token.

import path from "path";
import { Agent, Dispatcher1Wrapper, FormData, type Dispatcher } from "undici";
import net from "net";
import { Collection } from "@discordjs/collection";
import type * as Discord from "discord.js";
import type {
	GatewayDispatchPayload,
	GatewayReadyDispatchData,
	GatewaySendPayload,
} from "discord-api-types/v10";
import { log } from "../log";

export function edgeSocketDir(): string | undefined {
	return process.env.INTERPUNCT_EDGE_SOCKET_DIR || undefined;
}

/** The `agent` option of discord.js's REST client (@discordjs/rest, on undici 6). */
type RestAgent = NonNullable<
	NonNullable<Discord.ClientOptions["rest"]>["agent"]
>;

/**
 * An undici 8 dispatcher for an undici 6 caller (discord.js's @discordjs/rest). The wrapper
 * translates undici 6's handler API; this also drops the `dispatcher` option that undici 6's
 * request() leaves in the options it dispatches, and copies a multipart body from Node's
 * FormData (which @discordjs/rest builds) into undici 8's: undici 8 refuses both.
 */
class Undici6Dispatcher extends Dispatcher1Wrapper {
	dispatch(
		opts: Dispatcher.DispatchOptions & { dispatcher?: unknown },
		handler: Dispatcher.DispatchHandler,
	): boolean {
		const { dispatcher: _, ...rest } = opts;
		const body: unknown = rest.body;
		if (body instanceof globalThis.FormData) {
			const form = new FormData();
			for (const [name, value] of body) form.append(name, value);
			rest.body = form;
		}
		return super.dispatch(rest, handler);
	}
}

/**
 * discord.js client options for REST through the edge. Without INTERPUNCT_EDGE_SOCKET_DIR
 * (only `--gen-docs`, which doesn't connect) there's nothing to set; connectEdgeGateway()
 * refuses to start then.
 */
export function edgeRestOptions():
	{ rest: { api: string; agent: RestAgent } } | undefined {
	const dir = edgeSocketDir();
	if (!dir) return undefined;
	return {
		rest: {
			// the host is ignored: the agent connects to the socket
			api: "http://interpunct-edge/api",
			// discord.js's @discordjs/rest calls it through its own undici 6 (so it is an
			// undici 6 Dispatcher to the type checker)
			agent: new Undici6Dispatcher(
				new Agent({
					connect: { socketPath: path.join(dir, "rest.sock") },
				}),
			) as unknown as RestAgent,
		},
	};
}

// ---- gateway ------------------------------------------------------------------------
//
// The edge runs the shards (src/edge/gateway.ts) and relays their events here. discord.js
// gets them through a sharding strategy (ws.buildStrategy), so the Client, its caches and
// every handler work as if it ran the shards itself.

// discord.js 14 runs its own @discordjs/ws 1, whose manager the strategy gets, so the types
// come from discord.js rather than from the @discordjs/ws this package depends on (2).
type BuildStrategy = NonNullable<
	NonNullable<Discord.ClientOptions["ws"]>["buildStrategy"]
>;
type WebSocketManager = Parameters<BuildStrategy>[0];
type IShardingStrategy = ReturnType<BuildStrategy>;
type ShardStatus =
	Awaited<ReturnType<IShardingStrategy["fetchStatus"]>> extends Collection<
		number,
		infer S
	>
		? S
		: never;
/** @discordjs/ws's WebSocketShardStatus values. */
const Status = { Idle: 0, Connecting: 1, Ready: 3 } as const;

/**
 * The events discord.js's WebSocketManager listens for, with @discordjs/ws 1's payloads:
 * one object that carries the shard id.
 */
type ManagerEvents = {
	dispatch: { data: GatewayDispatchPayload; shardId: number };
	ready: { data: GatewayReadyDispatchData; shardId: number };
	hello: { shardId: number };
	resumed: { shardId: number };
	closed: { code: number; shardId: number };
	heartbeat: {
		latency: number;
		heartbeatAt: number;
		ackAt: number;
		shardId: number;
	};
	error: { error: Error; shardId: number };
};

/** What the edge sends (the protocol: src/edge/gateway.ts). */
type EdgeMessage =
	| { t: "hello"; shardCount: number; shardIds: number[] }
	| { t: "started" }
	| ({ t: "event"; shard: number } & ShardEvent);
type ShardEvent =
	| { event: "dispatch"; data: GatewayDispatchPayload }
	| { event: "ready"; data: GatewayReadyDispatchData }
	| { event: "hello" }
	| { event: "resumed" }
	| { event: "closed"; code: number }
	| {
			event: "heartbeat";
			latency: number;
			heartbeatAt: number;
			ackAt: number;
	  }
	| { event: "error"; message: string };

export type EdgeGateway = {
	shardCount: number;
	shardIds: number[];
	strategy: (manager: WebSocketManager) => IShardingStrategy;
};

/** This bot process's index and the number of bot processes: INTERPUNCT_BOT_PROCESS="i/n". */
export function botProcess(): { index: number; count: number } {
	const m = /^(\d+)\/(\d+)$/.exec(process.env.INTERPUNCT_BOT_PROCESS ?? "");
	if (!m) return { index: 0, count: 1 };
	return { index: +m[1], count: +m[2] };
}

/**
 * Connects to the edge's gateway socket and learns which shards this process gets.
 * If the edge goes away, the bot process exits (systemd restarts it; the edge closes the
 * shards of a bot that left, so the next one identifies afresh).
 */
export function connectEdgeGateway(intents: number): Promise<EdgeGateway> {
	const dir = edgeSocketDir();
	if (!dir)
		throw new Error(
			"INTERPUNCT_EDGE_SOCKET_DIR is not set: the bot only connects through the edge (src/edge)",
		);
	const sock = net.connect(path.join(dir, "gateway.sock"));
	sock.setEncoding("utf8");
	const send = (msg: unknown) => sock.write(JSON.stringify(msg) + "\n");
	let onMessage: (msg: EdgeMessage) => void = () => {};
	let buf = "";
	sock.on("data", (chunk: string) => {
		buf += chunk;
		let nl: number;
		while ((nl = buf.indexOf("\n")) >= 0) {
			const line = buf.slice(0, nl);
			buf = buf.slice(nl + 1);
			onMessage(JSON.parse(line) as EdgeMessage);
		}
	});

	return new Promise((resolve, reject) => {
		let connected = false;
		sock.once("error", (e) => {
			if (!connected) reject(e);
		});
		sock.on("close", () => {
			if (!connected)
				return reject(
					new Error("the edge closed the gateway connection"),
				);
			log.info(
				"The edge's gateway connection closed; exiting so the bot restarts with it.",
			);
			process.exit(1);
		});
		const { index, count } = botProcess();
		send({ t: "hello", process: index, processes: count, intents });
		onMessage = (msg) => {
			if (msg.t !== "hello")
				return reject(new Error("unexpected message from the edge"));
			connected = true;
			resolve({
				shardCount: msg.shardCount,
				shardIds: msg.shardIds,
				strategy: (manager) =>
					new EdgeStrategy(manager, send, (h) => (onMessage = h)),
			});
		};
	});
}

class EdgeStrategy implements IShardingStrategy {
	private status = new Collection<number, ShardStatus>();
	private started?: () => void;

	constructor(
		private manager: WebSocketManager,
		private sendRaw: (msg: unknown) => void,
		setHandler: (h: (msg: EdgeMessage) => void) => void,
	) {
		setHandler((msg) => {
			try {
				this.onMessage(msg);
			} catch (e) {
				// discord.js's handlers throw now and then (e.g. on a payload missing a field).
				// With its own shards that ends up as an unhandled rejection, not a crash: same here.
				void Promise.reject(
					e instanceof Error ? e : new Error(String(e)),
				);
			}
		});
	}

	private onMessage(msg: EdgeMessage): void {
		if (msg.t === "started") {
			this.started?.();
			return;
		}
		if (msg.t !== "event") return;
		const shardId: number = msg.shard;
		switch (msg.event) {
			case "dispatch":
				this.emit("dispatch", {
					data: msg.data,
					shardId,
				});
				break;
			case "ready":
				this.status.set(shardId, Status.Ready);
				this.emit("ready", { data: msg.data, shardId });
				break;
			case "hello":
				this.status.set(shardId, Status.Connecting);
				this.emit("hello", { shardId });
				break;
			case "resumed":
				this.status.set(shardId, Status.Ready);
				this.emit("resumed", { shardId });
				break;
			case "closed":
				this.status.set(shardId, Status.Connecting);
				this.emit("closed", {
					code: msg.code,
					shardId,
				});
				break;
			case "heartbeat":
				this.emit("heartbeat", {
					latency: msg.latency,
					heartbeatAt: msg.heartbeatAt,
					ackAt: msg.ackAt,
					shardId,
				});
				break;
			case "error":
				this.emit("error", {
					error: new Error(msg.message),
					shardId,
				});
				break;
		}
	}

	private emit<K extends keyof ManagerEvents>(
		event: K,
		payload: ManagerEvents[K],
	): void {
		(
			this.manager as unknown as {
				emit(event: string, payload: unknown): unknown;
			}
		).emit(event, payload);
	}

	spawn(shardIds: number[]): void {
		for (const id of shardIds) this.status.set(id, Status.Idle);
	}

	connect(): Promise<void> {
		return new Promise((resolve) => {
			this.started = resolve;
			this.sendRaw({
				t: "start",
				presence: this.manager.options.initialPresence,
			});
		});
	}

	destroy(): void {
		// the edge closes the shards when this process's connection goes away
		for (const id of this.status.keys()) this.status.set(id, Status.Idle);
	}

	send(shardId: number, payload: GatewaySendPayload): void {
		this.sendRaw({ t: "send", shard: shardId, d: payload });
	}

	fetchStatus(): Collection<number, ShardStatus> {
		return this.status.clone();
	}
}

// ---- process identity -----------------------------------------------------------------
//
// A bot process has several shards (INTERPUNCT_BOT_PROCESS="i/n": the shards with
// id % n == i, so process i has shard i).

/** A number for this process: its index among the bot processes. */
export function processId(): number {
	return botProcess().index;
}

/** Whether this process runs once-per-bot jobs (it has shard 0). */
export function isFirstProcess(): boolean {
	return botProcess().index === 0;
}
