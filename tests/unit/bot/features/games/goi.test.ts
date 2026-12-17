// src/bot/features/games/getting-over-it/game.ts: a move's outcome comes from ctx.random.

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
	gettingOverIt,
	createGettingOverIt,
	parseGoiData,
} from "../../../../../src/bot/features/games/getting-over-it/game";
import { testCtx } from "../../../helpers/test-ctx";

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

	it("goi.json passes its checks", () => {
		const raw: unknown = JSON.parse(
			fs.readFileSync(
				"src/bot/features/games/getting-over-it/goi.json",
				"utf-8",
			),
		);
		expect(() => parseGoiData(raw)).not.toThrow();
	});

	it("an outcome with a misspelled key is refused, naming where", () => {
		const raw = {
			emojis: {},
			start: "a",
			levels: { a: { text: "", up: [{ msg: "x", chancE: 5 }] } },
		};
		expect(() => parseGoiData(raw)).toThrow(
			"goi.json: levels.a.up[0] has unknown keys chancE",
		);
	});

	it("an outcome that goes to a level goi.json doesn't have is refused, naming it", () => {
		const raw = {
			emojis: {},
			start: "a",
			levels: { a: { text: "", up: [{ msg: "x", goto: "b" }] } },
		};
		expect(() => parseGoiData(raw)).toThrow(
			"goi.json: outcomes go to levels it doesn't have: a.up → b",
		);
	});

	it("a game stored on a level an older goi.json didn't have is on the level that move goes to now", async () => {
		const stuck = { ...createGettingOverIt("1"), level: "furnihouse" };
		const r = await gettingOverIt.update(
			stuck,
			"GO_up",
			testCtx({ userId: "1", random: [0] }),
		);
		if (!("state" in r) || !r.state) throw new Error("no state");
		expect(r.state.events).toHaveLength(1);
	});
});
