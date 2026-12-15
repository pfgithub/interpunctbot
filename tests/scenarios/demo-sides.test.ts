// The demo compares two bots side by side, and each side's chat box and Apps menu offer
// that side's own bot's commands: the state gives each side the commands its bot
// registered. Here the right side's bot has the test-only commands (fwtest) and the left
// side's doesn't.

import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Demo, PLAYGROUND } from "../../demo/server";

const ROOT = path.join(__dirname, "../..");

describe("demo with two sides", () => {
	const demo = new Demo({
		sides: [
			{ label: "before", ref: "working tree", root: ROOT },
			{
				label: "after",
				ref: "working tree, test features",
				root: ROOT,
				env: { INTERPUNCT_TEST_FEATURE: "1" },
			},
		],
		restMs: 0,
		gatewayMs: 0,
	});
	beforeAll(async () => {
		await demo.start();
		await demo.load(PLAYGROUND);
	}, 60_000);
	afterAll(() => demo.stop());

	const names = (side: number, type: number) =>
		demo
			.state()
			.sides[side]!.commands.filter((c) => (c.type ?? 1) === type)
			.map((c) => c.name);

	it("each side offers its own bot's slash commands", () => {
		expect(names(0, 1)).toContain("help");
		expect(names(0, 1)).not.toContain("fwtest");
		expect(names(1, 1)).toContain("fwtest");
	});

	it("each side's Apps menu has its own bot's message commands", () => {
		for (const side of [0, 1]) {
			const own = [
				...demo.sides[side]!.discord.registeredCommands.values(),
			]
				.filter((c: { type?: number }) => c.type === 3)
				.map((c: { name: string }) => c.name);
			expect(own.length).toBeGreaterThan(0);
			expect(names(side, 3)).toEqual(own);
		}
	});
});
