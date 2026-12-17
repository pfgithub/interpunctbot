// A test file's scope on a shared fake (FakeDiscord.beginScope): the waits look only at the
// guilds the file created, and at what belongs to no guild.

import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { FakeDiscord } from "../../../../sim/fake-discord";
import { sleep } from "../../../../src/lib/sleep";

let discord: FakeDiscord | undefined;
afterEach(async () => {
	await discord?.stop();
	discord = undefined;
});

/** A channel's GET, held by the fake until released. */
function getChannel(d: FakeDiscord, channelId: string): Promise<unknown> {
	return fetch(`${d.apiUrl}/v10/channels/${channelId}`, {
		headers: { authorization: `Bot ${d.token}` },
	}).then((r) => r.json());
}

/** A shard that identifies and handles nothing. */
async function connect(d: FakeDiscord): Promise<WebSocket> {
	const ws = new WebSocket(d.baseUrl.replace("http", "ws") + "/gateway");
	let ready = false;
	ws.on("message", (raw) => {
		const msg = JSON.parse((raw as Buffer).toString());
		if (msg.t === "READY") ready = true;
	});
	await new Promise((r) => ws.once("open", r));
	ws.send(JSON.stringify({ op: 2, d: { token: d.token, intents: 0 } }));
	while (!ready) await sleep(5);
	return ws;
}

describe("a test file's scope", () => {
	it("counts only the file's guilds, and what belongs to none, as the bot's work", async () => {
		const d = (discord = await FakeDiscord.start());
		const earlier = d.createGuild();
		const earlierChannel = earlier.addChannel("old");
		d.beginScope();
		const mine = d.createGuild();
		const myChannel = mine.addChannel("new");
		expect(d.inScope(earlier.id)).toBe(false);
		expect(d.inScope(mine.id)).toBe(true);
		expect(d.inScope(undefined)).toBe(true);

		const release = d.heldResponses.hold("GET /channels/:channel");
		const old = getChannel(d, earlierChannel.id);
		while (d.inflight === 0) await sleep(5);
		expect(d.botBusy()).toBe(false);
		const current = getChannel(d, myChannel.id);
		while (d.inflight === 1) await sleep(5);
		expect(d.botBusy()).toBe(true);
		release();
		await Promise.all([old, current]);
		expect(d.botBusy()).toBe(false);
	});

	it("waits for the file's guilds' gateway events, not an earlier file's", async () => {
		const d = (discord = await FakeDiscord.start());
		// before the guilds: their GUILD_CREATEs aren't sent
		const ws = await connect(d);
		const earlier = d.createGuild();
		d.beginScope();
		const mine = d.createGuild();
		d.dispatch("GUILD_ROLE_DELETE", { guild_id: earlier.id, role_id: "1" });
		expect(d.botBusy()).toBe(false);
		await d.eventsHandled(100);
		d.dispatch("GUILD_ROLE_DELETE", { guild_id: mine.id, role_id: "1" });
		expect(d.botBusy()).toBe(true);
		await expect(d.eventsHandled(100)).rejects.toThrow(
			"didn't finish handling gateway events",
		);
		ws.terminate();
	});

	it("without a scope, every guild counts", async () => {
		const d = (discord = await FakeDiscord.start());
		const guild = d.createGuild();
		expect(d.inScope(guild.id)).toBe(true);
		expect(d.inScope("1")).toBe(true);
	});
});
