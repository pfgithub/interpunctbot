// src/transport/edge-gateway.ts: EdgeGateway's view of its shards, fed by a stand-in for the
// edge's gateway socket (src/edge/gateway.ts speaks the same protocol).

import { mkdtempSync, rmSync } from "fs";
import net from "net";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EdgeGateway } from "../../../src/transport/edge-gateway";
import { edgeSocketPath } from "../../../src/edge/socket-path";

type Sent = Record<string, unknown>;

const realSetTimeout = globalThis.setTimeout;
const sleep = (ms: number) => new Promise<void>((r) => realSetTimeout(r, ms));

let dir: string;
let server: net.Server;
let edge: net.Socket | undefined;

beforeEach(() => {
	dir = mkdtempSync(path.join(os.tmpdir(), "edge-gateway-"));
	vi.stubEnv("INTERPUNCT_EDGE_SOCKET_DIR", dir);
});
// the gateway exits the process when the edge goes away, which each test's end does
vi.spyOn(process, "exit").mockImplementation(() => undefined as never);

afterEach(async () => {
	vi.useRealTimers();
	edge?.destroy();
	edge = undefined;
	await new Promise((r) => server.close(r));
	rmSync(dir, { recursive: true, force: true });
	vi.unstubAllEnvs();
});

/** A connected EdgeGateway with these shards, and a way to send it the edge's shard events. */
async function connect(shardIds: number[], shardCount = shardIds.length) {
	const received: Sent[] = [];
	server = net.createServer((sock) => {
		edge = sock;
		sock.setEncoding("utf8");
		let buf = "";
		sock.on("data", (chunk: string) => {
			buf += chunk;
			let nl: number;
			while ((nl = buf.indexOf("\n")) >= 0) {
				const msg = JSON.parse(buf.slice(0, nl)) as Sent;
				buf = buf.slice(nl + 1);
				received.push(msg);
				if (msg.t === "hello")
					sock.write(
						JSON.stringify({ t: "hello", shardCount, shardIds }) +
							"\n",
					);
				if (msg.t === "start")
					sock.write(JSON.stringify({ t: "started" }) + "\n");
			}
		});
	});
	await new Promise<void>((r) =>
		server.listen(edgeSocketPath(dir, "gateway"), r),
	);
	const gateway = new EdgeGateway();
	const log: string[] = [];
	gateway.on("dispatch", (p, id) => log.push(`dispatch ${p.t} ${id}`));
	gateway.on("shardReady", (id) => log.push(`shardReady ${id}`));
	gateway.on("ready", () => log.push("ready"));
	gateway.on("resumed", (id) => log.push(`resumed ${id}`));
	gateway.on("reconnecting", (id) => log.push(`reconnecting ${id}`));
	gateway.on("disconnected", (id, code) =>
		log.push(`disconnected ${id} ${code}`),
	);
	await gateway.connect(1);

	/** Sends shard events and waits until the gateway has read them. */
	const send = async (...events: Sent[]) => {
		// each event logs one line, except hello and heartbeat (none); a READY or guild can
		// add shardReady and ready
		const lines = () =>
			log.filter((l) => !l.startsWith("shardReady") && l !== "ready")
				.length;
		const want =
			lines() +
			events.filter((e) => e.event !== "hello" && e.event !== "heartbeat")
				.length;
		for (const ev of events)
			edge!.write(JSON.stringify({ t: "event", ...ev }) + "\n");
		// real timers: a test may fake setTimeout
		for (let i = 0; lines() < want && i < 200; i++) await sleep(10);
		expect(lines()).toBe(want);
		if (events.some((e) => e.event === "hello" || e.event === "heartbeat"))
			await sleep(50);
	};
	return { gateway, log, received, send };
}

const dispatch = (shard: number, t: string, d: unknown): Sent => ({
	shard,
	event: "dispatch",
	data: { op: 0, s: 1, t, d },
});
const ready = (shard: number, guilds: string[]) =>
	dispatch(shard, "READY", {
		guilds: guilds.map((id) => ({ id, unavailable: true })),
		user: { id: "bot" },
		application: { id: "app" },
	});
const guildCreate = (shard: number, id: string) =>
	dispatch(shard, "GUILD_CREATE", { id });
const guildDelete = (shard: number, id: string) =>
	dispatch(shard, "GUILD_DELETE", { id, unavailable: true });

describe("EdgeGateway", () => {
	it("KNOWN BUG: throws at once, outside the promise, when INTERPUNCT_EDGE_SOCKET_DIR isn't set", () => {
		vi.stubEnv("INTERPUNCT_EDGE_SOCKET_DIR", "");
		server = net.createServer();
		expect(() => new EdgeGateway().connect(0)).toThrow(
			"INTERPUNCT_EDGE_SOCKET_DIR is not set",
		);
	});

	it("starts its shards with the identify presence", async () => {
		const { received, gateway } = await connect([0]);
		expect(received).toEqual([
			{ t: "hello", process: 0, processes: 1, intents: 1 },
			{
				t: "start",
				presence: {
					activities: [],
					afk: false,
					since: null,
					status: "online",
				},
			},
		]);
		expect(gateway.getShardCount()).toBe(1);
		expect(gateway.ready).toBe(false);
		expect(gateway.readyShards()).toEqual([]);
	});

	it("is ready once every guild READY listed has come, after the handlers saw it", async () => {
		const { gateway, log, send } = await connect([0]);
		await send(ready(0, ["a", "b"]), guildCreate(0, "a"));
		expect(gateway.ready).toBe(false);
		// an unavailable guild counts as come: it may stay away for an outage
		await send(guildDelete(0, "b"));
		expect(log).toEqual([
			"dispatch READY 0",
			"dispatch GUILD_CREATE 0",
			"dispatch GUILD_DELETE 0",
			"shardReady 0",
			"ready",
		]);
		expect(gateway.ready).toBe(true);
		expect(gateway.readyShards()).toEqual([0]);
	});

	it("is ready at READY when READY lists no guilds", async () => {
		const { log, send } = await connect([0]);
		await send(ready(0, []));
		expect(log).toEqual(["dispatch READY 0", "shardReady 0", "ready"]);
	});

	it("stops waiting 15 s after the last guild came", async () => {
		const { gateway, log, send } = await connect([0]);
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		await send(ready(0, ["a", "b", "c"]));
		vi.advanceTimersByTime(14_000);
		await send(guildCreate(0, "a"));
		// the wait starts again at each guild
		vi.advanceTimersByTime(14_000);
		expect(gateway.ready).toBe(false);
		vi.advanceTimersByTime(1_000);
		expect(gateway.ready).toBe(true);
		expect(log.slice(-2)).toEqual(["shardReady 0", "ready"]);
		// a guild after ready is just an event
		await send(guildCreate(0, "b"));
		expect(log.at(-1)).toBe("dispatch GUILD_CREATE 0");
	});

	it("is ready when every shard of the process is", async () => {
		const { gateway, log, send } = await connect([0, 2], 4);
		expect(gateway.getShardCount()).toBe(4);
		expect(gateway.shardIds).toEqual([0, 2]);
		await send(ready(0, []));
		expect(gateway.ready).toBe(false);
		expect(gateway.readyShards()).toEqual([0]);
		await send(ready(2, ["x"]));
		expect(gateway.ready).toBe(false);
		await send(guildCreate(2, "x"));
		expect(log.filter((l) => !l.startsWith("dispatch"))).toEqual([
			"shardReady 0",
			"shardReady 2",
			"ready",
		]);
	});

	it("follows reconnects, resumes and fresh sessions, and is ready only once", async () => {
		const { gateway, log, send } = await connect([0]);
		await send(ready(0, []));
		log.length = 0;

		await send({ shard: 0, event: "closed", code: 1006 });
		expect(gateway.readyShards()).toEqual([]);
		// stays ready once ready (the metrics gauge reads it)
		expect(gateway.ready).toBe(true);
		await send(
			{ shard: 0, event: "hello" },
			{ shard: 0, event: "resumed" },
		);
		expect(gateway.readyShards()).toEqual([0]);

		// an invalid session: a fresh identify, READY and its guilds again
		await send({ shard: 0, event: "closed", code: 4009 });
		await send({ shard: 0, event: "hello" }, ready(0, ["a"]));
		expect(gateway.readyShards()).toEqual([]);
		await send(guildCreate(0, "a"));
		expect(gateway.readyShards()).toEqual([0]);

		expect(log).toEqual([
			"reconnecting 0",
			"resumed 0",
			"reconnecting 0",
			"dispatch READY 0",
			"dispatch GUILD_CREATE 0",
			"shardReady 0",
		]);
	});

	it("reports a close it doesn't come back from as disconnected", async () => {
		const { gateway, log, send } = await connect([0]);
		await send(ready(0, []));
		log.length = 0;
		await send({ shard: 0, event: "closed", code: 4004 });
		expect(log).toEqual(["disconnected 0 4004"]);
		expect(gateway.readyShards()).toEqual([]);
	});

	it("goes on waiting for its guilds when it resumes", async () => {
		const { gateway, log, send } = await connect([0]);
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		await send(ready(0, ["a", "b", "c"]), guildCreate(0, "a"));
		await send({ shard: 0, event: "closed", code: 1006 });
		// no wait runs while it's closed
		vi.advanceTimersByTime(60_000);
		expect(gateway.ready).toBe(false);
		await send(
			{ shard: 0, event: "hello" },
			{ shard: 0, event: "resumed" },
		);
		expect(gateway.readyShards()).toEqual([]);
		// the resume replays what the shard missed
		await send(guildCreate(0, "b"));
		expect(gateway.ready).toBe(false);
		vi.advanceTimersByTime(15_000);
		expect(gateway.ready).toBe(true);
		expect(gateway.readyShards()).toEqual([0]);
		expect(log.filter((l) => !l.startsWith("dispatch"))).toEqual([
			"reconnecting 0",
			"resumed 0",
			"shardReady 0",
			"ready",
		]);
	});

	it("reports the average heartbeat latency of the shards that have had one", async () => {
		const { gateway, send } = await connect([0, 1]);
		expect(gateway.ping).toBeUndefined();
		await send({ shard: 0, event: "heartbeat", latency: 41 });
		// a shard without a heartbeat yet isn't counted
		await vi.waitFor(() => expect(gateway.ping).toBe(41));
		await send({ shard: 1, event: "heartbeat", latency: 59 });
		await vi.waitFor(() => expect(gateway.ping).toBe(50));
	});

	it("sends gateway payloads to the edge for a shard", async () => {
		const { gateway, received } = await connect([0]);
		gateway.send(0, {
			op: 3,
			d: { activities: [], afk: false, since: null, status: "idle" },
		} as never);
		await vi.waitFor(() => expect(received).toHaveLength(3));
		expect(received[2]).toEqual({
			t: "send",
			shard: 0,
			d: {
				op: 3,
				d: { activities: [], afk: false, since: null, status: "idle" },
			},
		});
	});
});
