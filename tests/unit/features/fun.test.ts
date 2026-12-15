// src/bot/features/fun: the name award pads by when Discord can't give it (award.ts), and
// the commands that draw from ctx.random.

import { describe, expect, it } from "vitest";
import { displayName } from "../../../src/bot/features/fun/award";
import { ping } from "../../../src/bot/features/fun/ping";
import { needle } from "../../../src/bot/features/fun/spoilers";
import { testCtx } from "../../../src/bot/framework/testing";

describe("displayName", () => {
	it("nickname, display name or username; empty when the lookup fails", async () => {
		const ctx = testCtx();
		const failing = {
			...ctx,
			discord: {
				...ctx.discord,
				member: async () => {
					throw Object.assign(new Error("Internal Server Error"), {
						status: 500,
					});
				},
			},
		};
		expect(await displayName(failing, "1", "5")).toBe("");
		const named = testCtx({
			members: {
				"1/5": {
					user: { id: "5", username: "u", globalName: "G" },
					nick: undefined,
					joinedAt: 0,
					roles: [],
				},
			},
			users: { "6": { id: "6", username: "six", globalName: undefined } },
		});
		expect(await displayName(named, "1", "5")).toBe("G");
		expect(await displayName(named, "1", "6")).toBe("six");
	});
});

describe("fun commands draw from ctx.random", () => {
	const text = async (r: unknown) => JSON.stringify(await r);

	it("ping misses when the random number is over 0.9", async () => {
		expect(await text(ping.run(testCtx({ random: [0.5] }), {}))).toContain(
			"Pong!",
		);
		expect(await text(ping.run(testCtx({ random: [0.95] }), {}))).toContain(
			"misses",
		);
	});

	it("the needle is where the random number puts it", async () => {
		const first = await text(needle.run(testCtx({ random: [0] }), {}));
		expect(first).toContain("Find the needle (|):\\n|||||");
		const last = await text(needle.run(testCtx({ random: [0.999] }), {}));
		expect(last).toMatch(/\|\|\|\|\|"/);
	});
});
