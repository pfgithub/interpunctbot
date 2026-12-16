// src/bot/features/games/battleship/game.ts: a board press changes the game's row with a
// stage compare-and-set; another player's press can land between its read and its write.

import { describe, expect, it } from "vitest";
import {
	battleshipPlayerBoard,
	type BattleshipPlayerBoardState,
	type BattleshipState,
} from "../../../../../src/bot/features/games/battleship/game";
import {
	emptyGrid,
	placeShip,
} from "../../../../../src/bot/features/games/battleship/rules";
import type { ElementStore } from "../../../../../src/bot/framework/elements/store";
import { testCtx } from "../../../helpers/test-ctx";
import { memoryElements } from "../../../helpers/memory-db";

const fleet = () => {
	const g = emptyGrid();
	for (const ship of [1, 2, 3, 4, 5])
		placeShip(g, { x: 0, y: ship - 1, direction: [1, 0], ship });
	return g;
};

describe("battleship boards", () => {
	it("both players press Ready at once", async () => {
		const elements = await memoryElements();
		const game: BattleshipState = {
			phase: "placing",
			players: ["alice", "bob"],
			grids: [fleet(), fleet()],
			ready: [false, false],
			turn: 0,
		};
		const gameId = await elements.insert("BSG", game, 0);
		// bob's Ready is stored right after alice's press read the game
		let raced = false;
		const racing = Object.assign(Object.create(elements) as ElementStore, {
			async load(id: number) {
				const row = await elements.load(id);
				if (row && id === gameId && !raced) {
					raced = true;
					const bob = structuredClone(row.state) as typeof game;
					bob.ready[1] = true;
					await elements.advance(id, row.stage, bob, 0);
				}
				return row;
			},
		});
		const board = {
			game: gameId,
			seat: 0,
			view: "mine",
			crosshair: {},
		} as unknown as BattleshipPlayerBoardState;
		const r = await battleshipPlayerBoard.update(
			board,
			"ready",
			testCtx({ elements: racing, userId: "alice" }),
		);
		expect(raced).toBe(true);
		// alice's Ready is made again on bob's: both are ready
		expect(r).toMatchObject({
			state: { seen: { phase: "playing", ready: [true, true] } },
		});
		expect((await elements.load(gameId))!.state).toMatchObject({
			phase: "playing",
			ready: [true, true],
			last: "Both players are ready.",
		});
		expect((await elements.load(gameId))!.stage).toBe(2);
	});

	it("a game row that keeps changing: try again", async () => {
		const elements = await memoryElements();
		const game: BattleshipState = {
			phase: "placing",
			players: ["alice", "bob"],
			grids: [fleet(), fleet()],
			ready: [false, false],
			turn: 0,
		};
		const gameId = await elements.insert("BSG", game, 0);
		// every read is followed by another write
		const racing = Object.assign(Object.create(elements) as ElementStore, {
			async load(id: number) {
				const row = await elements.load(id);
				if (row && id === gameId)
					await elements.advance(id, row.stage, row.state, 0);
				return row;
			},
		});
		const board = {
			game: gameId,
			seat: 0,
			view: "mine",
			crosshair: {},
		} as unknown as BattleshipPlayerBoardState;
		const r = await battleshipPlayerBoard.update(
			board,
			"ready",
			testCtx({ elements: racing, userId: "alice" }),
		);
		// as JSON: a Text is its markdown and pings
		expect(JSON.parse(JSON.stringify(r))).toMatchObject({
			response: {
				kind: "error",
				error: {
					text: {
						markdown:
							"The game changed while you pressed: try again.",
					},
				},
			},
		});
	});
});
