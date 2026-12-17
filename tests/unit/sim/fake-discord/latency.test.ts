// The fake Discord's latency model (sim/fake-discord/latency.ts): REST calls and gateway events
// are delayed as configured, per-route delays replace the default, and gateway events keep
// their order.

import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { FakeDiscord } from "../../../../sim/fake-discord";
import { Latency } from "../../../../sim/fake-discord/latency";
import { sleep } from "../../../../src/lib/sleep";

let discord: FakeDiscord | undefined;
afterEach(async () => {
	await discord?.stop();
	discord = undefined;
});

async function timed(fn: () => Promise<unknown>): Promise<number> {
	const start = performance.now();
	await fn();
	return performance.now() - start;
}

/** The bot's own user, by id (GET /users/:user). */
function getMe(d: FakeDiscord) {
	return fetch(`${d.apiUrl}/v10/users/${d.botUser.id}`, {
		headers: { authorization: `Bot ${d.token}` },
	}).then((r) => r.json());
}

/** Connect and identify; resolves with the socket and a list the dispatches land in. */
async function connect(d: FakeDiscord) {
	const ws = new WebSocket(d.baseUrl.replace("http", "ws") + "/gateway");
	const got: { t: string; at: number }[] = [];
	ws.on("message", (raw) => {
		const msg = JSON.parse((raw as Buffer).toString());
		if (msg.op === 0) got.push({ t: msg.t, at: performance.now() });
	});
	await new Promise((r) => ws.once("open", r));
	ws.send(JSON.stringify({ op: 2, d: { token: d.token, intents: 0 } }));
	while (!got.some((g) => g.t === "READY")) await sleep(5);
	return { ws, got };
}

describe("latency model", () => {
	// a call without latency is quick, but a busy machine (the scenario tests' bots run
	// beside these) can take a few hundred ms: the delays here are longer than that
	it("no latency by default", async () => {
		discord = await FakeDiscord.start();
		expect(discord.latency.rest("GET /users/:user")).toBe(0);
		expect(await timed(() => getMe(discord!))).toBeLessThan(400);
	});

	it("delays every REST call by restMs; a route's own delay replaces it", async () => {
		discord = await FakeDiscord.start();
		discord.latency.set({ restMs: 600 });
		expect(await timed(() => getMe(discord!))).toBeGreaterThanOrEqual(590);
		discord.latency.set({ routes: { "GET /users/:user": 0 } });
		expect(await timed(() => getMe(discord!))).toBeLessThan(400);
		expect(discord.latency.rest("GET /gateway/bot")).toBe(600);
	});

	it("counts requests in flight", async () => {
		discord = await FakeDiscord.start();
		discord.latency.set({ restMs: 100 });
		const pending = getMe(discord);
		await vi.waitFor(() => expect(discord!.inflight).toBe(1));
		await pending;
		expect(discord.inflight).toBe(0);
	});

	it("delays gateway events by gatewayMs, in order", async () => {
		discord = await FakeDiscord.start();
		const { ws, got } = await connect(discord);
		discord.latency.set({ gatewayMs: 80 });
		const sent = performance.now();
		for (const t of ["A", "B", "C"]) discord.dispatch(t, {});
		// a shorter delay for a later event doesn't let it overtake
		discord.latency.set({ gatewayMs: 0 });
		discord.dispatch("D", {});
		while (got.length < 5) await sleep(5);
		ws.close();
		expect(got.slice(1).map((g) => g.t)).toEqual(["A", "B", "C", "D"]);
		expect(got[1]!.at - sent).toBeGreaterThanOrEqual(70);
	});
});

describe("Latency.gateway", () => {
	it("runs at once when there is no delay and nothing queued", () => {
		const l = new Latency();
		let ran = false;
		l.gateway(() => (ran = true));
		expect(ran).toBe(true);
	});

	it("clear() drops what is queued", async () => {
		const l = new Latency({ gatewayMs: 20 });
		let ran = false;
		l.gateway(() => (ran = true));
		l.clear();
		await sleep(50);
		expect(ran).toBe(false);
	});
});
