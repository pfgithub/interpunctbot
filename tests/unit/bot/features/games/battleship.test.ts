// src/bot/features/games/battleship/rules.ts: placing ships and firing.

import { describe, expect, it } from "vitest";
import {
	emptyGrid,
	fireShot,
	placeShip,
	shipFits,
	placed,
	shipsLeft,
	squareName,
} from "../../../../../src/bot/features/games/battleship/rules";

describe("battleship rules", () => {
	it("places a ship where it fits, and moves it", () => {
		const g = emptyGrid();
		expect(placeShip(g, { x: 0, y: 0, direction: [1, 0], ship: 1 })).toBe(
			true,
		);
		expect(g.tiles[0]!.slice(0, 6).map((t) => t.ship)).toEqual([
			1, 1, 1, 1, 1, 0,
		]);
		// off the board, or over another ship
		expect(shipFits(g, { x: 7, y: 0, direction: [1, 0], ship: 2 })).toBe(
			false,
		);
		expect(placeShip(g, { x: 2, y: 0, direction: [0, 1], ship: 2 })).toBe(
			false,
		);
		// a ship may move over where it is now
		expect(placeShip(g, { x: 1, y: 0, direction: [1, 0], ship: 1 })).toBe(
			true,
		);
		expect(g.tiles[0]![0]!.ship).toBe(0);
		expect([...placed(g)]).toEqual([1]);
	});

	it("misses, hits, sinks, and wins on the last ship", () => {
		const g = emptyGrid();
		[1, 2, 3, 4, 5].forEach((ship) =>
			placeShip(g, { x: 0, y: ship - 1, direction: [1, 0], ship }),
		);
		expect(shipsLeft(g)).toBe(5);
		expect(fireShot(g, 9, 9)).toEqual({ result: "miss" });
		expect(fireShot(g, 0, 4)).toEqual({ result: "hit" });
		expect(fireShot(g, 1, 4)).toEqual({ result: "sunk", ship: 5 });
		expect(shipsLeft(g)).toBe(4);
		for (const [y, length] of [5, 4, 3, 3].entries())
			for (let x = 0; x < length; x++) {
				const shot = fireShot(g, x, y);
				if (y === 3 && x === length - 1)
					expect(shot).toEqual({ result: "won", ship: 4 });
			}
		expect(shipsLeft(g)).toBe(0);
	});

	it("a forged direction or ship number doesn't fit (a press's custom_id carries them)", () => {
		const g = emptyGrid();
		// `put,0,0`: the whole carrier on one square
		expect(shipFits(g, { x: 0, y: 0, direction: [0, 0], ship: 1 })).toBe(
			false,
		);
		expect(placeShip(g, { x: 0, y: 0, direction: [0, 0], ship: 1 })).toBe(
			false,
		);
		expect(g.tiles[0]!.slice(0, 2).map((t) => t.ship)).toEqual([0, 0]);
		// `put,2,0`: a carrier with gaps; `put,0.5,0.5`
		expect(shipFits(g, { x: 0, y: 1, direction: [2, 0], ship: 2 })).toBe(
			false,
		);
		expect(
			shipFits(g, { x: 0, y: 1, direction: [0.5, 0.5], ship: 2 }),
		).toBe(false);
		// `ship,9`, `ship,0`: no such ship
		expect(shipFits(g, { x: 0, y: 2, direction: [1, 0], ship: 9 })).toBe(
			false,
		);
		expect(shipFits(g, { x: 0, y: 2, direction: [1, 0], ship: 0 })).toBe(
			false,
		);
	});

	it("names squares by letter and number", () => {
		expect([squareName(0, 0), squareName(1, 3), squareName(9, 9)]).toEqual([
			"A1",
			"B4",
			"J10",
		]);
	});
});
