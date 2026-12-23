// src/bot/features/fun: the commands that draw from ctx.random.

import { describe, expect, it } from "vitest";
import { ping, pong } from "../../../../../src/bot/features/fun/ping";
import { needle } from "../../../../../src/bot/features/fun/spoilers";
import { testCtx } from "../../../helpers/test-ctx";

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
