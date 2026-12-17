// The gateway: the WebSocket connections the bot's shards open (hello, heartbeats, identify,
// READY and the guilds' GUILD_CREATE, member requests), and dispatching events to the shard
// each belongs to, in the order they happened. What the bot sent over it (identifies,
// presence) and every event dispatched are kept on the FakeDiscord, for the tests.

import { GatewayOpcodes as Op } from "discord-api-types/v10";
import type { WebSocket } from "ws";
import type { FakeDiscord } from "../fake-discord.ts";
import { memberToApi, shardOf } from "./world.ts";
import type { EventHandling, MessageHandling } from "./waiting.ts";
import { recordEvent, recordPresence } from "./record.ts";

export class Gateway {
	/** connected, identified gateway sockets and their [shard id, shard count] */
	private readonly sockets = new Map<WebSocket, [number, number]>();
	/**
	 * What each socket was sent that the bot reports handling: once the socket closes (the
	 * edge closes a leaving bot process's shards) the bot never will, so it counts as done.
	 */
	private readonly sentOn = new Map<
		WebSocket,
		{ messages: [channelId: string, messageId: string][]; seqs: number[] }
	>();
	private seq = 0;
	/** dispatchSoon's events, not sent yet */
	private pendingDispatches: [string, unknown][] = [];

	constructor(
		private readonly fake: FakeDiscord,
		private readonly handling: MessageHandling,
		private readonly events: EventHandling,
	) {}

	/** The shard id of each open, identified socket (a shard connected twice is listed twice). */
	connectedShards(): number[] {
		return [...this.sockets.values()].map(([shard]) => shard).sort();
	}

	/** Drops every gateway connection, as a network failure would; the shards reconnect. */
	drop(): void {
		for (const ws of this.sockets.keys()) ws.terminate();
	}

	/**
	 * Gateway echoes of REST actions go out on the next tick (after the REST
	 * response), but never after an event dispatched later: like real Discord,
	 * the gateway stream stays in the order things happened.
	 */
	dispatchSoon(t: string, d: unknown): void {
		this.pendingDispatches.push([t, d]);
		setImmediate(() => this.flush());
	}

	/** Sends the events dispatchSoon holds now. */
	flush(): void {
		const pending = this.pendingDispatches;
		this.pendingDispatches = [];
		for (const [t, d] of pending) this.dispatchNow(t, d);
	}

	dispatch(t: string, d: unknown): void {
		this.flush();
		this.dispatchNow(t, d);
	}

	/** Whether an event of a guild `counts` takes is waiting to go out (dispatchSoon). */
	pending(
		counts: (guildId: string | undefined) => boolean = () => true,
	): boolean {
		return this.pendingDispatches.some(([t, d]) => counts(guildOf(t, d)));
	}

	/** Whether a MESSAGE_CREATE in the channel is waiting to go out (dispatchSoon). */
	messageCreatePending(channelId: string): boolean {
		return this.pendingDispatches.some(
			([t, d]) =>
				t === "MESSAGE_CREATE" &&
				(d as { channel_id?: string }).channel_id === channelId,
		);
	}

	/** The event as a dispatch payload, numbered and kept for the tests. */
	private payload(t: string, d: unknown) {
		const payload = { op: Op.Dispatch, t, s: ++this.seq, d };
		this.fake.gatewaySent.push(payload);
		return payload;
	}

	/** One socket only (READY). */
	private dispatchTo(ws: WebSocket, t: string, d: unknown): void {
		const text = JSON.stringify(this.payload(t, d));
		this.fake.latency.gateway(() => ws.send(text));
	}

	private dispatchNow(t: string, d: unknown): void {
		recordEvent(this.fake, t, d);
		const payload = this.payload(t, d);
		const text = JSON.stringify(payload);
		// like Discord: guild events go to the guild's shard, everything else (DMs) to shard 0
		const guildId = guildOf(t, d);
		const message =
			t === "MESSAGE_CREATE"
				? (d as { channel_id: string; id: string })
				: undefined;
		let delivered = false;
		for (const [ws, [shard, count]] of this.sockets) {
			if ((guildId ? shardOf(guildId, count) : 0) === shard) {
				this.fake.latency.gateway(() => ws.send(text));
				delivered = true;
				const sent = this.sentOn.get(ws);
				if (message)
					sent?.messages.push([message.channel_id, message.id]);
				else sent?.seqs.push(payload.s);
			}
		}
		if (delivered && message)
			this.handling.delivered(message.channel_id, message.id);
		else if (delivered) this.events.delivered(payload.s, guildId);
	}

	/** A shard connected. */
	onConnection(ws: WebSocket): void {
		const fake = this.fake;
		const send = (p: {
			op: number;
			d: unknown;
			t?: string | null;
			s?: number | null;
		}) => ws.send(JSON.stringify({ t: null, s: null, ...p }));
		send({ op: Op.Hello, d: { heartbeat_interval: 41250 } });
		ws.on("message", (raw) => {
			// text frames arrive as one Buffer
			const msg = JSON.parse((raw as Buffer).toString());
			switch (msg.op) {
				case Op.Heartbeat:
					send({ op: Op.HeartbeatAck, d: null });
					break;
				case Op.Identify: {
					if (msg.d.token !== fake.token) {
						ws.close(4004, "Authentication failed.");
						return;
					}
					const [shard, count]: [number, number] = msg.d.shard ?? [
						0, 1,
					];
					this.sockets.set(ws, [shard, count]);
					this.sentOn.set(ws, { messages: [], seqs: [] });
					fake.lastIdentify = msg.d;
					fake.identifies.push(msg.d);
					const mine = [...fake.guilds.values()].filter(
						(g) => shardOf(g.id, count) === shard,
					);
					fake.emit("identify", msg.d);
					this.flush();
					if (fake.withholdReady.has(shard)) break;
					this.dispatchTo(ws, "READY", {
						v: 10,
						user: fake.botUser,
						guilds: mine.map((g) => ({
							id: g.id,
							unavailable: true,
						})),
						session_id: "fake-session",
						resume_gateway_url:
							fake.baseUrl.replace("http", "ws") + "/gateway",
						shard: msg.d.shard ?? [0, 1],
						application: { id: fake.applicationId, flags: 0 },
					});
					for (const g of mine) {
						if (g.unavailable) continue;
						g.delivered = true;
						this.dispatch("GUILD_CREATE", g.toGatewayPayload());
					}
					break;
				}
				case Op.PresenceUpdate:
					recordPresence(fake, msg.d);
					fake.presence = msg.d;
					fake.emit("presence", msg.d);
					break;
				case Op.RequestGuildMembers: {
					// everything in one chunk
					const guild = fake.guilds.get(msg.d.guild_id);
					if (!guild) break;
					const ids: string[] | undefined =
						msg.d.user_ids === undefined
							? undefined
							: [msg.d.user_ids].flat();
					const members = [...guild.members.values()].filter(
						(m) => !ids || ids.includes(m.user.id),
					);
					this.dispatchTo(ws, "GUILD_MEMBERS_CHUNK", {
						guild_id: guild.id,
						members: members.map(memberToApi),
						chunk_index: 0,
						chunk_count: 1,
						...(msg.d.nonce ? { nonce: msg.d.nonce } : {}),
					});
					break;
				}
				case Op.Resume: // not supported: force a fresh identify
					send({ op: Op.InvalidSession, d: false });
					break;
				default:
					break;
			}
		});
		ws.on("close", () => {
			this.sockets.delete(ws);
			const sent = this.sentOn.get(ws);
			this.sentOn.delete(ws);
			for (const [channelId, messageId] of sent?.messages ?? [])
				this.handling.handled(channelId, messageId);
			for (const seq of sent?.seqs ?? []) this.events.handled(seq);
		});
	}
}

/** The guild an event belongs to: its guild_id, or a GUILD_* event's own id. */
function guildOf(t: string, d: unknown): string | undefined {
	const fields = (d ?? {}) as { guild_id?: unknown; id?: unknown };
	if (typeof fields.guild_id === "string") return fields.guild_id;
	if (t.startsWith("GUILD_") && typeof fields.id === "string")
		return fields.id;
	return undefined;
}
