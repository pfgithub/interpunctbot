// Unit tests for the edge's gateway relay (src/edge/gateway.ts): which bot process gets which
// shards. The end-to-end checks against the fake Discord are in tests/scenarios/edge*.test.ts.

import * as http from "node:http";
import * as net from "node:net";
import type { AddressInfo } from "node:net";
import type { RESTGetAPIGatewayBotResult } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import {
	createGatewayRelay,
	IdentifyThrottler,
	sharedIdentifyThrottler,
} from "../../../src/edge/gateway";
import { sleep } from "../../../src/lib/sleep";

/** a logger that prints nothing */
const quiet = { error() {}, warn() {}, info() {}, debug() {} };

/** Discord's answer to GET /gateway/bot: one shard. */
const GATEWAY_BOT: RESTGetAPIGatewayBotResult = {
	url: "wss://unused",
	shards: 1,
	session_start_limit: {
		total: 1000,
		remaining: 1000,
		reset_after: 0,
		max_concurrency: 1,
	},
};

/** A Discord whose GET /gateway/bot answers only once `release` is called. */
async function slowDiscord() {
	let release!: () => void;
	const released = new Promise<void>((r) => (release = r));
	const server = http.createServer((req, res) => {
		void released.then(() => {
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify(GATEWAY_BOT));
		});
	});
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	const port = (server.address() as AddressInfo).port;
	return { upstream: `http://127.0.0.1:${port}/api`, release, server };
}

/** Connects a bot process and sends its hello; resolves with its first reply, or "closed". */
function hello(port: number): {
	sock: net.Socket;
	reply: Promise<unknown>;
	connected: Promise<void>;
} {
	const sock = net.connect(port, "127.0.0.1");
	const connected = new Promise<void>((r) => sock.once("connect", r));
	sock.write(
		JSON.stringify({ t: "hello", processes: 1, process: 0, intents: 1 }) +
			"\n",
	);
	let buf = "";
	sock.setEncoding("utf8");
	const reply = new Promise<unknown>((resolve) => {
		sock.on("data", (chunk: string) => {
			buf += chunk;
			const nl = buf.indexOf("\n");
			if (nl >= 0) resolve(JSON.parse(buf.slice(0, nl)));
		});
		sock.on("close", () => resolve("closed"));
	});
	return { sock, reply, connected };
}

describe("gateway relay", () => {
	it("frees the shards of a bot process that leaves during its hello", async () => {
		const discord = await slowDiscord();
		const { server } = createGatewayRelay({
			token: "unused",
			upstream: discord.upstream,
			log: quiet,
		});
		await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
		const port = (server.address() as AddressInfo).port;

		// the first process says hello and leaves while the edge asks Discord for the shard count
		const first = hello(port);
		await first.connected;
		await sleep(50);
		first.sock.destroy();
		await sleep(50);
		discord.release();
		await sleep(50);

		// the next process with that index gets the shard
		const second = hello(port);
		expect(await second.reply).toEqual({
			t: "hello",
			shardCount: 1,
			shardIds: [0],
		});

		second.sock.destroy();
		await new Promise((r) => server.close(r));
		discord.server.closeAllConnections();
		await new Promise((r) => discord.server.close(r));
	});
});

/**
 * A Discord whose first GET /gateway/bot fails (a 404: REST doesn't retry it, and unlike a 401
 * it doesn't drop the token), then answers.
 */
async function flakyDiscord() {
	let calls = 0;
	const server = http.createServer((req, res) => {
		res.setHeader("content-type", "application/json");
		if (calls++ === 0) {
			res.statusCode = 404;
			res.end(JSON.stringify({ message: "404: Not Found", code: 0 }));
			return;
		}
		res.end(JSON.stringify(GATEWAY_BOT));
	});
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	const port = (server.address() as AddressInfo).port;
	return { upstream: `http://127.0.0.1:${port}/api`, server };
}

describe("gateway relay, Discord failing once", () => {
	it("asks Discord again after a failed shard count", async () => {
		const discord = await flakyDiscord();
		const { server } = createGatewayRelay({
			token: "unused",
			upstream: discord.upstream,
			log: quiet,
		});
		await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
		const port = (server.address() as AddressInfo).port;

		// the first hello fails: Discord didn't answer
		expect(await hello(port).reply).toBe("closed");
		// Discord answers now: the next process gets the shard
		const second = hello(port);
		expect(await second.reply).toEqual({
			t: "hello",
			shardCount: 1,
			shardIds: [0],
		});
		second.sock.destroy();

		await new Promise((r) => server.close(r));
		discord.server.closeAllConnections();
		await new Promise((r) => discord.server.close(r));
	});
});

describe("gateway relay, hellos it refuses", () => {
	/** A relay over a Discord that answers at once; the reasons it closed connections for. */
	async function relay() {
		const discord = await slowDiscord();
		discord.release();
		const closed: unknown[] = [];
		const info: string[] = [];
		const log = {
			...quiet,
			info: (event: string) => void info.push(event),
			warn: (_event: string, fields?: { reason?: unknown }) =>
				void closed.push(fields?.reason),
		};
		const { server } = createGatewayRelay({
			token: "unused",
			upstream: discord.upstream,
			log,
		});
		await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
		const port = (server.address() as AddressInfo).port;
		const close = async () => {
			await new Promise((r) => server.close(r));
			discord.server.closeAllConnections();
			await new Promise((r) => discord.server.close(r));
		};
		return { port, closed, info, close };
	}
	const helloLine = (process: number, processes: number) =>
		JSON.stringify({ t: "hello", processes, process, intents: 1 }) + "\n";

	it("refuses a process index with no shards", async () => {
		const r = await relay();
		// one shard, two processes: process 1 has none
		const sock = net.connect(r.port, "127.0.0.1");
		sock.write(helloLine(1, 2));
		const reply = await new Promise<unknown>((resolve) => {
			let buf = "";
			sock.setEncoding("utf8");
			sock.on("data", (c: string) => {
				buf += c;
				const nl = buf.indexOf("\n");
				if (nl >= 0) resolve(JSON.parse(buf.slice(0, nl)));
			});
			sock.on("close", () => resolve("closed"));
		});
		expect(reply).toBe("closed");
		expect(r.closed).toEqual(["no shards for process 1 of 2 (1 shard(s))"]);
		await r.close();
	});

	it("refuses a second hello in the same read as a second hello", async () => {
		const r = await relay();
		const sock = net.connect(r.port, "127.0.0.1");
		sock.write(helloLine(0, 1) + helloLine(0, 1));
		// read what comes (the first hello's answer) so the close arrives
		sock.resume();
		await new Promise((resolve) => sock.on("close", resolve));
		expect(r.closed).toEqual(["hello twice"]);
		await r.close();
	});

	it("refuses a second start in the same read before starting any shard", async () => {
		const r = await relay();
		const sock = net.connect(r.port, "127.0.0.1");
		sock.setEncoding("utf8");
		const greeted = new Promise((resolve) => sock.once("data", resolve));
		sock.write(helloLine(0, 1));
		await greeted;
		const start = JSON.stringify({ t: "start", presence: null }) + "\n";
		sock.write(start + start);
		await new Promise((resolve) => sock.on("close", resolve));
		expect(r.closed).toEqual(["start out of order"]);
		expect(r.info).not.toContain("starting shards");
		await r.close();
	});
});

describe("the shared identify throttler", () => {
	/** A manager whose first GET /gateway/bot fails, then answers. */
	function flakyManager() {
		let calls = 0;
		return {
			get calls() {
				return calls;
			},
			fetchGatewayInformation: async () => {
				if (calls++ === 0) throw new Error("Discord didn't answer");
				return GATEWAY_BOT;
			},
		};
	}

	it("asks Discord again after a failed first fetch", async () => {
		const get = sharedIdentifyThrottler();
		const manager = flakyManager();
		await expect(get(manager)).rejects.toThrow("Discord didn't answer");
		// the next identify asks again, and keeps the answer
		const throttler = await get(manager);
		expect(manager.calls).toBe(2);
		expect(await get(manager)).toBe(throttler);
		expect(manager.calls).toBe(2);
	});

	it("is one throttler for every manager", async () => {
		const get = sharedIdentifyThrottler();
		const a = flakyManager();
		await a.fetchGatewayInformation().catch(() => {});
		const first = await get(a);
		expect(await get(flakyManager())).toBe(first);
	});
});

describe("the identify throttler", () => {
	const never = new AbortController().signal;

	it("lets a bucket's first identify through at once, the next after the interval", async () => {
		const t = new IdentifyThrottler(1, 100);
		const start = Date.now();
		await t.waitForIdentify(0, never);
		expect(Date.now() - start).toBeLessThan(50);
		await t.waitForIdentify(0, never);
		expect(Date.now() - start).toBeGreaterThanOrEqual(100);
	});

	it("keeps buckets apart", async () => {
		const t = new IdentifyThrottler(2, 1000);
		const start = Date.now();
		await Promise.all([
			t.waitForIdentify(0, never),
			t.waitForIdentify(1, never),
		]);
		expect(Date.now() - start).toBeLessThan(500);
	});

	it("drops an aborted wait, and the next still waits its turn", async () => {
		const t = new IdentifyThrottler(1, 100);
		await t.waitForIdentify(0, never);
		const abort = new AbortController();
		const aborted = t.waitForIdentify(0, abort.signal);
		abort.abort(new Error("shard closed"));
		await expect(aborted).rejects.toThrow("shard closed");
		const start = Date.now();
		await t.waitForIdentify(0, never);
		expect(Date.now() - start).toBeGreaterThanOrEqual(50);
	});
});
