// src/bot/features/games/battleship/old-boards.ts: the setup-only boards posted before the
// game was finished.

import { describe, expect, it } from "vitest";
import {
	battleshipOldBoard,
	type BattleshipOldBoardState,
} from "../../../src/bot/features/games/battleship/old-boards";
import { emptyGrid } from "../../../src/bot/features/games/battleship/rules";
import { testCtx } from "../test-ctx";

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
