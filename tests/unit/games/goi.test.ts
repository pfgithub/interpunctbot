// src/bot/features/games/getting-over-it/game.ts: a move's outcome comes from ctx.random.

import { describe, expect, it } from "vitest";
import {
	gettingOverIt,
	createGettingOverIt,
} from "../../../src/bot/features/games/getting-over-it/game";
import { testCtx } from "../test-ctx";

describe("goi", () => {
	it("the same random number picks the same outcome", async () => {
		const press = async (random: number) => {
			const r = await gettingOverIt.update(
				createGettingOverIt("1"),
				"GO_up",
				testCtx({ userId: "1", random: [random] }),
			);
			if (!("state" in r) || !r.state) throw new Error("no state");
			return r.state.events;
		};
		expect(await press(0)).toEqual(await press(0));
		expect(await press(0)).toHaveLength(1);
	});
});
