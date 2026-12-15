// The fake's stubbed third-party HTTP (discord.external, tests/harness/no-network.cjs): a
// registered stub answers, an unregistered URL is a 404 and recorded as unhandled.

import { afterEach, describe, expect, it } from "vitest";
import { FakeDiscord } from "../../harness/fake-discord";

let discord: FakeDiscord | undefined;
afterEach(async () => {
	await discord?.stop();
	discord = undefined;
});

describe("external stubs", () => {
	it("KNOWN BUG: a stub registered without a status answers 404", async () => {
		discord = await FakeDiscord.start();
		discord.external.set("example.com/raw/abc", { body: "hello" });
		const res = await fetch(
			`${discord.baseUrl}/__external/example.com/raw/abc`,
		);
		expect(res.status).toBe(404);
		expect(await res.text()).toBe("hello");
		expect(discord.unhandled).toEqual([]);
	});

	it("an unregistered URL answers 404 and is recorded as unhandled", async () => {
		discord = await FakeDiscord.start();
		const res = await fetch(
			`${discord.baseUrl}/__external/example.com/nothing`,
		);
		expect(res.status).toBe(404);
		expect(discord.unhandled.map((c) => c.route)).toEqual([
			"EXTERNAL example.com/nothing",
		]);
	});
});
