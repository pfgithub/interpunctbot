// The bot's gateway: the edge (src/edge/gateway.ts) runs the shards with the token and relays
// this process's shards' events over its unix socket in INTERPUNCT_EDGE_SOCKET_DIR. REST goes
// through the edge too (./edge-rest.ts).

import net from "net";
import { EventEmitter } from "events";
import {
	GatewayCloseCodes,
	GatewayDispatchEvents,
	PresenceUpdateStatus,
	type GatewayDispatchPayload,
	type GatewayPresenceUpdateData,
	type GatewaySendPayload,
} from "discord-api-types/v10";
import { logger } from "../observability/log";
import { edgeSocketPath } from "../edge-protocol/socket-path";
import type {
	BotToEdge,
	EdgeToBot,
	ShardEvent,
} from "../edge-protocol/protocol";
import { env } from "../env";
import { botProcess } from "./bot-process";
import { backgroundStartedBy } from "../observability/background";
import { testEvent, testEventsOn } from "../observability/test-events";

const log = logger("gateway");

/** The presence the shards identify with; the "ip!help on N servers" activity follows once ready (src/bot/activity.ts). */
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
	/** the latency of its last heartbeat (ms), once it has had one */
	ping?: number;
	/** after READY: the guilds whose GUILD_CREATE (or GUILD_DELETE) hasn't come yet */
	waitingFor?: Set<string>;
	timer?: NodeJS.Timeout;
};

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
	private count = 1;
	private ids: readonly number[] = [];
	private shards = new Map<number, Shard>();
	private sendRaw?: (msg: BotToEdge) => void;
	private allReady = false;

	/** This process's shards. */
	get shardIds(): readonly number[] {
		return this.ids;
	}

	/**
	 * The bot's total shard count (the edge's); this process has shardIds of them. A method,
	 * as @discordjs/core's Client calls it.
	 */
	getShardCount(): number {
		return this.count;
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

	/** the average heartbeat latency of the shards that have had one (ms); undefined before any */
	get ping(): number | undefined {
		const pings = [...this.shards.values()].flatMap((s) => s.ping ?? []);
		return pings.length
			? pings.reduce((a, b) => a + b, 0) / pings.length
			: undefined;
	}

	/**
	 * Connects to the edge's gateway socket, learns which shards this process gets and starts
	 * them. If the edge goes away, the bot process exits (systemd restarts it; the edge closes
	 * the shards of a bot that left, so the next one identifies afresh).
	 */
	connect(intents: number): Promise<void> {
		const dir = env.edgeSocketDir;
		if (!dir)
			return Promise.reject(
				new Error(
					"INTERPUNCT_EDGE_SOCKET_DIR is not set: the bot only connects through the edge (src/edge)",
				),
			);
		const sock = net.connect(edgeSocketPath(dir, "gateway"));
		sock.setEncoding("utf8");
		const send = (msg: BotToEdge) => sock.write(JSON.stringify(msg) + "\n");
		let onMessage: (msg: EdgeToBot) => void = () => {};
		let buf = "";
		sock.on("data", (chunk: string) => {
			buf += chunk;
			let nl: number;
			while ((nl = buf.indexOf("\n")) >= 0) {
				const line = buf.slice(0, nl);
				buf = buf.slice(nl + 1);
				onMessage(JSON.parse(line) as EdgeToBot);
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
				log.warn(
					"the edge closed the connection, exiting to restart with it",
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
				this.count = msg.shardCount;
				this.ids = msg.shardIds;
				for (const id of msg.shardIds)
					this.shards.set(id, { ready: false });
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

	/**
	 * Hands a dispatch to its handlers; in the tests, then says when they and the work they
	 * started in the background are done (a test waits for that instead of sleeping).
	 */
	private dispatch(data: GatewayDispatchPayload, id: number): void {
		if (!testEventsOn()) {
			this.emit("dispatch", data, id);
			return;
		}
		const work = backgroundStartedBy(() => this.emit("dispatch", data, id));
		void Promise.allSettled(work).then(() =>
			testEvent({
				event: "gatewayEventHandled",
				type: data.t,
				seq: data.s,
			}),
		);
	}

	private onShardEvent(id: number, ev: ShardEvent): void {
		const shard = this.shards.get(id);
		if (!shard) return;
		switch (ev.event) {
			case "dispatch": {
				// handlers first, so a "ready" after the last GUILD_CREATE sees that guild
				this.dispatch(ev.data, id);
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
