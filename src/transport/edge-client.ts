// The bot's side of the edge (src/edge), its only way to Discord: REST calls go to the edge's
// unix socket in INTERPUNCT_EDGE_SOCKET_DIR (the edge adds the token), and the gateway events
// come from the edge's shards. The bot process never has the token.

import path from "path";
import { Agent } from "undici";
import net from "net";
import { Collection } from "@discordjs/collection";
import {
	WebSocketShardEvents,
	WebSocketShardStatus,
	type IShardingStrategy,
	type WebSocketManager,
} from "@discordjs/ws";
import type {
	GatewayDispatchPayload,
	GatewayReadyDispatchData,
	GatewaySendPayload,
} from "discord-api-types/v10";
import { log } from "../log";

export function edgeSocketDir(): string | undefined {
	return process.env.INTERPUNCT_EDGE_SOCKET_DIR || undefined;
}

/**
 * discord.js client options for REST through the edge. Without INTERPUNCT_EDGE_SOCKET_DIR
 * (only `--gen-docs`, which doesn't connect) there's nothing to set; connectEdgeGateway()
 * refuses to start then.
 */
export function edgeRestOptions():
	{ rest: { api: string; agent: Agent } } | undefined {
	const dir = edgeSocketDir();
	if (!dir) return undefined;
	return {
		rest: {
			// the host is ignored: the agent connects to the socket
			api: "http://interpunct-edge/api",
			agent: new Agent({
				connect: { socketPath: path.join(dir, "rest.sock") },
			}),
		},
	};
}

// ---- gateway ------------------------------------------------------------------------
//
// The edge runs the shards (src/edge/gateway.ts) and relays their events here. discord.js
// gets them through a sharding strategy (ws.buildStrategy), so the Client, its caches and
// every handler work as if it ran the shards itself.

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
	private status = new Collection<number, WebSocketShardStatus>();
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
		const m = this.manager;
		switch (msg.event) {
			case "dispatch":
				m.emit(WebSocketShardEvents.Dispatch, {
					data: msg.data,
					shardId,
				});
				break;
			case "ready":
				this.status.set(shardId, WebSocketShardStatus.Ready);
				m.emit(WebSocketShardEvents.Ready, { data: msg.data, shardId });
				break;
			case "hello":
				this.status.set(shardId, WebSocketShardStatus.Connecting);
				m.emit(WebSocketShardEvents.Hello, { shardId });
				break;
			case "resumed":
				this.status.set(shardId, WebSocketShardStatus.Ready);
				m.emit(WebSocketShardEvents.Resumed, { shardId });
				break;
			case "closed":
				this.status.set(shardId, WebSocketShardStatus.Connecting);
				m.emit(WebSocketShardEvents.Closed, {
					code: msg.code,
					shardId,
				});
				break;
			case "heartbeat":
				m.emit(WebSocketShardEvents.HeartbeatComplete, {
					latency: msg.latency,
					heartbeatAt: msg.heartbeatAt,
					ackAt: msg.ackAt,
					shardId,
				});
				break;
			case "error":
				m.emit(WebSocketShardEvents.Error, {
					error: new Error(msg.message),
					shardId,
				});
				break;
		}
	}

	spawn(shardIds: number[]): void {
		for (const id of shardIds)
			this.status.set(id, WebSocketShardStatus.Idle);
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
		for (const id of this.status.keys())
			this.status.set(id, WebSocketShardStatus.Idle);
	}

	send(shardId: number, payload: GatewaySendPayload): void {
		this.sendRaw({ t: "send", shard: shardId, d: payload });
	}

	fetchStatus(): Collection<number, WebSocketShardStatus> {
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
