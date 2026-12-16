// src/bot/features/games/battleship/old-boards.ts: the setup-only boards posted before the
// game was finished.

import { describe, expect, it } from "vitest";
import {
	battleshipOldBoard,
	type BattleshipOldBoardState,
} from "../../../../../src/bot/features/games/battleship/old-boards";
import { emptyGrid } from "../../../../../src/bot/features/games/battleship/rules";
import { setTile } from "../../../../../src/bot/features/games/shared/grid";
import { testCtx } from "../../../helpers/test-ctx";

const PLAYER = "5";

/** Placing the carrier (5 long) from the crosshair at (8, 0). */
function placingCarrier(): BattleshipOldBoardState {
	return {
		your_board: emptyGrid(),
		their_board: emptyGrid(),
		initiator: PLAYER,
		crosshair: { x: 8, y: 0 },
		who: "your_board",
		ships: [false, true, true, true, true, true],
		placing_ship: { ship: 1 },
	};
}

describe("old battleship boards", () => {
	it("a press on a direction the ship doesn't fit in (an older render's) changes nothing", async () => {
		// right from (8, 0) leaves 2 squares for 5: this render draws the button disabled,
		// but a press from an older render still runs
		const update = await battleshipOldBoard.update(
			placingCarrier(),
			"PUT1,0",
			testCtx({ userId: PLAYER }),
		);
		if (!("state" in update) || !update.state) throw new Error("no state");
		const state = update.state;
		expect(state).toEqual(placingCarrier());
	});

	it("Fire from an older render, with no crosshair now, changes nothing", async () => {
		// the Fire button is disabled while nothing is aimed at, but an older render's
		// Fire still runs
		const state: BattleshipOldBoardState = {
			...placingCarrier(),
			crosshair: {},
			who: "their_board",
			placing_ship: undefined,
		};
		const update = await battleshipOldBoard.update(
			structuredClone(state),
			"FIRE",
			testCtx({ userId: PLAYER }),
		);
		if (!("state" in update) || !update.state) throw new Error("no state");
		expect(update.state).toEqual(state);
	});
});

describe("old battleship boards: renders and presses", () => {
	/** Presses `name` as `user`, returning the new state (the same one when refused). */
	async function press(
		state: BattleshipOldBoardState,
		name: string,
		user = PLAYER,
	): Promise<{ state: BattleshipOldBoardState; reply: unknown }> {
		const update = await battleshipOldBoard.update(
			structuredClone(state),
			name,
			testCtx({ userId: user }),
		);
		if ("state" in update && update.state)
			return { state: update.state, reply: undefined };
		return { state, reply: update };
	}

	it("each step of placing a ship, switching boards and firing renders as before", async () => {
		let state: BattleshipOldBoardState = {
			your_board: emptyGrid(),
			their_board: emptyGrid(),
			initiator: PLAYER,
			crosshair: {},
			who: "your_board",
			ships: [false, true, true, true, true, true],
		};
		const steps: [string, string?][] = [
			["NUM,x,2"],
			["NUM,y,3"],
			["NUM,y,7", "6"],
			["SHIPS"],
			["SHIP,2"],
			["PUT0,1"],
			["NUM,x,2"],
			["NUM,x,2"],
			["NUM,y,3"],
			["SHIPS"],
			["START"],
			["NUM,x,9"],
			["START"],
			["GOTO"],
			["NUM,x,4"],
			["NUM,y,5"],
			["FIRE"],
			["NUM,x,2"],
			["NUM,y,3"],
			["FIRE"],
			["GOTO"],
		];
		const renders: unknown[] = [
			battleshipOldBoard.render(state, testCtx()),
		];
		for (const [name, user] of steps) {
			const result = await press(state, name, user);
			state = result.state;
			renders.push({
				name,
				reply: result.reply,
				state,
				render: battleshipOldBoard.render(state, testCtx()),
			});
		}
		expect(renders).toMatchSnapshot();
	});

	it("your board with attacked tiles, and a placed ship while placing another", () => {
		const state: BattleshipOldBoardState = {
			your_board: emptyGrid(),
			their_board: emptyGrid(),
			initiator: PLAYER,
			crosshair: { x: 1, y: 1 },
			who: "your_board",
			ships: [false, false, true, true, true, true],
			placing_ship: { ship: 0 },
		};
		setTile(state.your_board, 0, 0, { ship: 1, attacked: true });
		setTile(state.your_board, 1, 0, { ship: 1, attacked: false });
		setTile(state.your_board, 5, 5, { ship: 0, attacked: true });
		setTile(state.their_board, 2, 2, { ship: 3, attacked: true });
		expect([
			battleshipOldBoard.render(state, testCtx()),
			battleshipOldBoard.render(
				{
					...state,
					placing_ship: { ship: 1 },
				},
				testCtx(),
			),
			battleshipOldBoard.render(
				{
					...state,
					placing_ship: undefined,
				},
				testCtx(),
			),
			battleshipOldBoard.render(
				{
					...state,
					placing_ship: undefined,
					who: "their_board",
				},
				testCtx(),
			),
		]).toMatchSnapshot();
	});
});
