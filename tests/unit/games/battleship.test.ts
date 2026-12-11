// src/bot/features/games/battleship/rules.ts: placing ships and firing.

import { describe, expect, it } from "vitest";
import {
	emptyGrid,
	fire,
	fits,
	place,
	placed,
	shipsLeft,
	square,
} from "../../../src/bot/features/games/battleship/rules";

describe("battleship rules", () => {
	it("places a ship where it fits, and moves it", () => {
		const g = emptyGrid();
		expect(place(g, 0, 0, [1, 0], 1)).toBe(true);
		expect(g.tiles[0]!.slice(0, 6).map((t) => t.ship)).toEqual([
			1, 1, 1, 1, 1, 0,
		]);
		// off the board, or over another ship
		expect(fits(g, 7, 0, [1, 0], 2)).toBe(false);
		expect(place(g, 2, 0, [0, 1], 2)).toBe(false);
		// a ship may move over where it is now
		expect(place(g, 1, 0, [1, 0], 1)).toBe(true);
		expect(g.tiles[0]![0]!.ship).toBe(0);
		expect([...placed(g)]).toEqual([1]);
	});

	it("misses, hits, sinks, and wins on the last ship", () => {
		const g = emptyGrid();
		[1, 2, 3, 4, 5].forEach((ship) => place(g, 0, ship - 1, [1, 0], ship));
		expect(shipsLeft(g)).toBe(5);
		expect(fire(g, 9, 9)).toEqual({ result: "miss" });
		expect(fire(g, 0, 4)).toEqual({ result: "hit" });
		expect(fire(g, 1, 4)).toEqual({ result: "sunk", ship: 5 });
		expect(shipsLeft(g)).toBe(4);
		for (const [y, length] of [5, 4, 3, 3].entries())
			for (let x = 0; x < length; x++) {
				const shot = fire(g, x, y);
				if (y === 3 && x === length - 1)
					expect(shot).toEqual({ result: "won", ship: 4 });
			}
		expect(shipsLeft(g)).toBe(0);
	});

	it("a forged direction or ship number doesn't fit (a press's custom_id carries them)", () => {
		const g = emptyGrid();
		// `put,0,0`: the whole carrier on one square
		expect(fits(g, 0, 0, [0, 0], 1)).toBe(false);
		expect(place(g, 0, 0, [0, 0], 1)).toBe(false);
		expect(g.tiles[0]!.slice(0, 2).map((t) => t.ship)).toEqual([0, 0]);
		// `put,2,0`: a carrier with gaps; `put,0.5,0.5`
		expect(fits(g, 0, 1, [2, 0], 2)).toBe(false);
		expect(fits(g, 0, 1, [0.5, 0.5], 2)).toBe(false);
		// `ship,9`, `ship,0`: no such ship
		expect(fits(g, 0, 2, [1, 0], 9)).toBe(false);
		expect(fits(g, 0, 2, [1, 0], 0)).toBe(false);
	});

	it("names squares by letter and number", () => {
		expect([square(0, 0), square(1, 3), square(9, 9)]).toEqual([
			"A1",
			"B4",
			"J10",
		]);
	});
});
