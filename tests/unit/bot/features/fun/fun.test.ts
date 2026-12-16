// src/bot/features/fun: the name award pads by when Discord can't give it (award.ts), and
// the commands that draw from ctx.random.

import { describe, expect, it } from "vitest";
import { awardeeName } from "../../../../../src/bot/features/fun/award";
import { ping, pong } from "../../../../../src/bot/features/fun/ping";
import { needle } from "../../../../../src/bot/features/fun/spoilers";
import { testCtx } from "../../../helpers/test-ctx";
import { asGuildId, asUserId } from "../../../helpers/ids";

describe("awardeeName", () => {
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
		expect(await awardeeName(failing, asGuildId("1"), asUserId("5"))).toBe(
			"",
		);
		const named = testCtx({
			members: {
				"1/5": {
					user: { id: asUserId("5"), username: "u", globalName: "G" },
					nick: undefined,
					joinedAt: 0,
					roles: [],
				},
			},
			users: {
				"6": {
					id: asUserId("6"),
					username: "six",
					globalName: undefined,
				},
			},
		});
		expect(await awardeeName(named, asGuildId("1"), asUserId("5"))).toBe(
			"G",
		);
		expect(await awardeeName(named, asGuildId("1"), asUserId("6"))).toBe(
			"six",
		);
	});
});

describe("fun commands draw from ctx.random", () => {
	const text = async (r: unknown) => JSON.stringify(await r);

	it("pong misses when the random number is over 0.9; ping never does", async () => {
		expect(await text(pong.run(testCtx({ random: [0.5] }), {}))).toContain(
			"Ping!",
		);
		expect(await text(pong.run(testCtx({ random: [0.95] }), {}))).toContain(
			"misses",
		);
		expect(await text(ping.run(testCtx({ random: [0.95] }), {}))).toContain(
			"Pong!",
		);
	});

	it("the needle is where the random number puts it", async () => {
		const first = await text(needle.run(testCtx({ random: [0] }), {}));
		expect(first).toContain("Find the needle (|):\\n|||||");
		const last = await text(needle.run(testCtx({ random: [0.999] }), {}));
		expect(last).toMatch(/\|\|\|\|\|"/);
	});
});
