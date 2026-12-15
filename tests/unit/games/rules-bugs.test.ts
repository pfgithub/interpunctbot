// The board games' rules (shared/board.ts GameConfig) and the games' text names.

import { describe, expect, it } from "vitest";
import { checkersRules } from "../../../src/bot/features/games/checkers/rules";
import { ultimateTicTacToeRules } from "../../../src/bot/features/games/ultimate-tic-tac-toe/rules";
import { ticTacToeCommand } from "../../../src/bot/features/games/tic-tac-toe/command";

const players = [{ id: "1" }, { id: "2" }];

describe("checkers", () => {
	it("KNOWN BUG: a selected piece offers a back move the board has no button for", () => {
		let state = checkersRules.setup(players);
		const pick = checkersRules.getMoves(state)[0]!;
		state = pick.apply(state);
		expect(state.status.s).toBe("moveany");
		const buttons = checkersRules.getMoves(state).map((m) => m.button);
		expect(buttons).toContain("↩️");
	});
});

describe("ultimate tic tac toe", () => {
	it("KNOWN BUG: a move changes the board it was listed on, not the state it is applied to", () => {
		let state = ultimateTicTacToeRules.setup(players);
		// pick the first small board, then play its first square
		state = ultimateTicTacToeRules.getMoves(state)[0]!.apply(state);
		const listed = structuredClone(state);
		const move = ultimateTicTacToeRules.getMoves(listed)[0]!;
		const given = structuredClone(state);
		const after = move.apply(given);
		const firstSquare = (s: typeof state) =>
			(s.board.tiles[0]![0] as { tiles: unknown[][] }).tiles[0]![0];
		expect(after).toBe(given);
		expect(firstSquare(after)).toBe(null);
		expect(firstSquare(listed)).toBe("x");
	});
});

describe("text names", () => {
	it("KNOWN BUG: one of tic tac toe's names is mojibake", () => {
		expect(ticTacToeCommand.textNames).toContain("tick tack toâ€™");
	});
});
