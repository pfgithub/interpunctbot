// The board games' rules (shared/board.ts GameConfig) and the games' text names.

import { describe, expect, it } from "vitest";
import { checkersRules } from "../../../src/bot/features/games/checkers/rules";
import { ultimateTicTacToeRules } from "../../../src/bot/features/games/ultimate-tic-tac-toe/rules";
import { ticTacToeCommand } from "../../../src/bot/features/games/tic-tac-toe/command";

const players = [{ id: "1" }, { id: "2" }];

describe("checkers", () => {
	it("a selected piece offers no back move (picking another piece is the way back)", () => {
		let state = checkersRules.setup(players);
		const pick = checkersRules.getMoves(state)[0]!;
		state = pick.apply(state);
		expect(state.status.s).toBe("moveany");
		const buttons = checkersRules.getMoves(state).map((m) => m.button);
		expect(buttons).not.toContain("↩️");
		expect(buttons.length).toBeGreaterThan(1);
	});
});

describe("ultimate tic tac toe", () => {
	it("a move changes the state it is applied to, not the one it was listed on", () => {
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
		expect(firstSquare(after)).toBe("x");
		expect(firstSquare(listed)).toBe(null);
	});
});

describe("text names", () => {
	it("tic tac toe's names are spelled right", () => {
		expect(ticTacToeCommand.textNames).toContain("tick tack to’");
		expect(ticTacToeCommand.textNames.join()).not.toMatch(/â€/);
	});
});
