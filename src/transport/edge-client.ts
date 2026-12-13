// The bot's side of the edge (src/edge), its only way to Discord: REST calls go to the edge's
// unix socket in INTERPUNCT_EDGE_SOCKET_DIR (the edge adds the token), and the gateway events
// come from the edge's shards. The bot process never has the token.

import net from "net";
import { EventEmitter } from "events";
import { Agent, Dispatcher1Wrapper, FormData, type Dispatcher } from "undici";
import { REST, type RESTOptions } from "@discordjs/rest";
import {
	GatewayCloseCodes,
	GatewayDispatchEvents,
	PresenceUpdateStatus,
	type GatewayDispatchPayload,
	type GatewayPresenceUpdateData,
	type GatewaySendPayload,
} from "discord-api-types/v10";
import { log } from "../log";
import { fromGateway } from "../appEmojis";
import { edgeSocketPath } from "../edge/socket-path";

function edgeSocketDir(): string | undefined {
	return process.env.INTERPUNCT_EDGE_SOCKET_DIR || undefined;
}

/**
 * An undici 8 dispatcher for an undici 6 caller (@discordjs/rest). The wrapper translates
 * undici 6's handler API; this also drops the `dispatcher` option that undici 6's request()
 * leaves in the options it dispatches, and copies a multipart body from Node's FormData
 * (which @discordjs/rest builds) into undici 8's: undici 8 refuses both.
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
 * The REST client, through the edge. Without INTERPUNCT_EDGE_SOCKET_DIR (only `--gen-docs`,
 * which makes no calls) it has no edge to go to; EdgeGateway.connect() refuses to start then.
 */
export function createRest(): REST {
	const dir = edgeSocketDir();
	const rest = new REST({
		version: "10",
		...(dir
			? {
					// the host is ignored: the agent connects to the socket
					api: "http://interpunct-edge/api",
					// @discordjs/rest calls it through its own undici 6 (so it is an undici 6
					// Dispatcher to the type checker)
					agent: new Undici6Dispatcher(
						new Agent({
							connect: {
								socketPath: edgeSocketPath(dir, "rest"),
							},
						}),
					) as unknown as RESTOptions["agent"],
				}
			: {}),
	});
	// @discordjs/rest refuses to send without a token: the edge replaces this one
	return rest.setToken("token-held-by-the-edge");
}

// ---- gateway ------------------------------------------------------------------------
//
// The edge runs the shards (src/edge/gateway.ts) and relays their events here.

/** What the edge sends (the protocol: src/edge/gateway.ts). */
type EdgeMessage =
	| { t: "hello"; shardCount: number; shardIds: number[] }
	| { t: "started" }
	| ({ t: "event"; shard: number } & ShardEvent);
type ShardEvent =
	| { event: "dispatch"; data: GatewayDispatchPayload }
	| { event: "ready" }
	| { event: "hello" }
	| { event: "resumed" }
	| { event: "closed"; code: number }
	| { event: "heartbeat"; latency: number }
	| { event: "error"; message: string };

/** The presence the shards identify with; the "ip!help on N servers" activity follows once ready (src/events/activity.ts). */
const INITIAL_PRESENCE: GatewayPresenceUpdateData = {
	activities: [],
	afk: false,
	since: null,
	status: PresenceUpdateStatus.Online,
};

/** After READY, a shard waits this long for each of its guilds' GUILD_CREATE before it's ready anyway. */
const WAIT_GUILD_MS = 15_000;

/** Close codes after which a shard doesn't reconnect. */
const UNRECOVERABLE = new Set<number>([
	GatewayCloseCodes.AuthenticationFailed,
	GatewayCloseCodes.InvalidShard,
	GatewayCloseCodes.ShardingRequired,
	GatewayCloseCodes.InvalidAPIVersion,
	GatewayCloseCodes.InvalidIntents,
	GatewayCloseCodes.DisallowedIntents,
]);

type Shard = {
	ready: boolean;
	/** the latency of its last heartbeat (ms), -1 before the first */
	ping: number;
	/** after READY: the guilds whose GUILD_CREATE (or GUILD_DELETE) hasn't come yet */
	waitingFor?: Set<string>;
	timer?: NodeJS.Timeout;
};

/** This bot process's index and the number of bot processes: INTERPUNCT_BOT_PROCESS="i/n". */
function botProcess(): { index: number; count: number } {
	const m = /^(\d+)\/(\d+)$/.exec(process.env.INTERPUNCT_BOT_PROCESS ?? "");
	if (!m) return { index: 0, count: 1 };
	// both groups are non-optional
	return { index: +m[1]!, count: +m[2]! };
}

export type EdgeGatewayEvents = {
	/** a gateway event; @discordjs/core's Client listens to this */
	dispatch: [data: GatewayDispatchPayload, shardId: number];
	/** a shard has its guilds after READY (or stopped waiting for them) */
	shardReady: [shardId: number];
	/** the first time every shard of this process is ready */
	ready: [];
	resumed: [shardId: number];
	reconnecting: [shardId: number];
	/** closed with a code after which it doesn't reconnect */
	disconnected: [shardId: number, code: number];
};

/**
 * The gateway as @discordjs/core's Client takes it (getShardCount, send and "dispatch"
 * events), for this process's shards. It also follows each shard's connection: a shard is
 * ready once, after READY, the GUILD_CREATEs of the guilds READY listed have come, so the
 * "ready" handlers see every guild.
 */
export class EdgeGateway extends EventEmitter<EdgeGatewayEvents> {
	/** the bot's total shard count; this process has shardIds of them */
	shardCount = 1;
	shardIds: number[] = [];
	private shards = new Map<number, Shard>();
	private sendRaw?: (msg: unknown) => void;
	private allReady = false;

	getShardCount(): number {
		return this.shardCount;
	}

	send(shardId: number, payload: GatewaySendPayload): void {
		this.sendRaw?.({ t: "send", shard: shardId, d: payload });
	}

	/** whether every shard has been ready at least once */
	get ready(): boolean {
		return this.allReady;
	}

	/** the shards whose connection is ready now */
	readyShards(): number[] {
		return [...this.shards].filter(([, s]) => s.ready).map(([id]) => id);
	}

	/** the average heartbeat latency of the shards (ms); -1 before any */
	get ping(): number {
		const pings = [...this.shards.values()].map((s) => s.ping);
		return pings.length
			? pings.reduce((a, b) => a + b, 0) / pings.length
			: -1;
	}

	/**
	 * Connects to the edge's gateway socket, learns which shards this process gets and starts
	 * them. If the edge goes away, the bot process exits (systemd restarts it; the edge closes
	 * the shards of a bot that left, so the next one identifies afresh).
	 */
	connect(intents: number): Promise<void> {
		const dir = edgeSocketDir();
		if (!dir)
			throw new Error(
				"INTERPUNCT_EDGE_SOCKET_DIR is not set: the bot only connects through the edge (src/edge)",
			);
		const sock = net.connect(edgeSocketPath(dir, "gateway"));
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
					return reject(
						new Error("unexpected message from the edge"),
					);
				connected = true;
				this.shardCount = msg.shardCount;
				this.shardIds = msg.shardIds;
				for (const id of msg.shardIds)
					this.shards.set(id, { ready: false, ping: -1 });
				this.sendRaw = send;
				onMessage = (m) => {
					if (m.t === "started") return resolve();
					if (m.t !== "event") return;
					try {
						this.onShardEvent(m.shard, m);
					} catch (e) {
						// a handler threw: an unhandled rejection (logged, counted), not a crash
						void Promise.reject(
							e instanceof Error ? e : new Error(String(e)),
						);
					}
				};
				send({ t: "start", presence: INITIAL_PRESENCE });
			};
		});
	}

	private onShardEvent(id: number, ev: ShardEvent): void {
		const shard = this.shards.get(id);
		if (!shard) return;
		switch (ev.event) {
			case "dispatch": {
				// handlers first, so a "ready" after the last GUILD_CREATE sees that guild
				this.emit("dispatch", fromGateway(ev.data), id);
				const { t, d } = ev.data;
				if (t === GatewayDispatchEvents.Ready) {
					shard.ready = false;
					shard.waitingFor = new Set(d.guilds.map((g) => g.id));
					this.checkGuilds(id, shard);
				} else if (
					shard.waitingFor &&
					(t === GatewayDispatchEvents.GuildCreate ||
						t === GatewayDispatchEvents.GuildDelete)
				) {
					shard.waitingFor.delete(d.id);
					this.checkGuilds(id, shard);
				}
				break;
			}
			case "hello":
				shard.ready = false;
				break;
			case "resumed":
				this.emit("resumed", id);
				// closed while it waited for its guilds: the resume replays the ones it missed
				if (shard.waitingFor) this.checkGuilds(id, shard);
				else shard.ready = true;
				break;
			case "closed":
				shard.ready = false;
				// a resume goes on waiting for the guilds that are still missing; a fresh READY
				// replaces them
				clearTimeout(shard.timer);
				if (UNRECOVERABLE.has(ev.code))
					this.emit("disconnected", id, ev.code);
				else this.emit("reconnecting", id);
				break;
			case "heartbeat":
				shard.ping = ev.latency;
				break;
			// "ready" (READY comes as a dispatch too) and "error" (the edge logs it)
		}
	}

	/** Ready once no guild is missing, or WAIT_GUILD_MS after the last one came. */
	private checkGuilds(id: number, shard: Shard): void {
		clearTimeout(shard.timer);
		if (shard.waitingFor?.size)
			shard.timer = setTimeout(
				() => this.shardReady(id, shard),
				WAIT_GUILD_MS,
			);
		else this.shardReady(id, shard);
	}

	private shardReady(id: number, shard: Shard): void {
		shard.waitingFor = undefined;
		shard.ready = true;
		this.emit("shardReady", id);
		if (this.allReady || this.readyShards().length < this.shards.size)
			return;
		this.allReady = true;
		this.emit("ready");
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
