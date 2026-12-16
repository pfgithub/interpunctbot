// The fake Discord's held answers (FakeDiscord.heldResponses): a held route waits until
// it's released, and clearing releases what is still waiting.

import { describe, expect, it } from "vitest";
import { HeldResponses } from "../../../../sim/fake-discord";
import { sleep } from "../../../../src/lib/sleep";

const settled = async (p: Promise<void>) => {
	let done = false;
	void p.then(() => (done = true));
	await sleep(10);
	return done;
};

describe("held responses", () => {
	it("waits until the route is released", async () => {
		const held = new HeldResponses();
		const release = held.hold("GET /channels/:channel");
		const waiting = held.wait("GET /channels/:channel");
		expect(await settled(waiting)).toBe(false);
		expect(await settled(held.wait("GET /users/:user"))).toBe(true);
		release();
		expect(await settled(waiting)).toBe(true);
	});
	it("releases a waiting answer when cleared", async () => {
		const held = new HeldResponses();
		held.hold("GET /channels/:channel");
		const waiting = held.wait("GET /channels/:channel");
		held.clear();
		expect(await settled(waiting)).toBe(true);
		expect(await settled(held.wait("GET /channels/:channel"))).toBe(true);
	});
	it("releases the previous hold when a route is held again", async () => {
		const held = new HeldResponses();
		held.hold("GET /channels/:channel");
		const first = held.wait("GET /channels/:channel");
		const release = held.hold("GET /channels/:channel");
		expect(await settled(first)).toBe(true);
		const second = held.wait("GET /channels/:channel");
		expect(await settled(second)).toBe(false);
		release();
		expect(await settled(second)).toBe(true);
	});
});
