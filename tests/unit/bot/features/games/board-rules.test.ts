// The board games' rules, without Discord (each game's rules.ts, shared/board-rules.ts
// BoardRules), and tic tac toe's text names.

import { describe, expect, it } from "vitest";
import {
	checkersRules,
	tileset as checkersTiles,
} from "../../../../../src/bot/features/games/checkers/rules";
import { ultimateTicTacToeRules } from "../../../../../src/bot/features/games/ultimate-tic-tac-toe/rules";
import {
	forEachTile,
	tileAt,
} from "../../../../../src/bot/features/games/shared/grid";
import { ticTacToeCommand } from "../../../../../src/bot/features/games/tic-tac-toe/command";

const players = [{ id: "1" }, { id: "2" }];

describe("checkers", () => {
	it("a win by taking the last piece says so", () => {
		const s = checkersRules.setup([{ id: "red" }, { id: "black" }]);
		forEachTile(s.board, (tile) => {
			tile.piece = undefined;
		});
		tileAt(s.board, 2, 1)!.piece = {
			color: "red",
			number: 2,
			king: false,
		};
		tileAt(s.board, 3, 2)!.piece = {
			color: "black",
			number: 0,
			king: false,
		};
		const pick = (button: string) =>
			checkersRules
				.moves(s)
				.find((m) => m.button === button)!
				.apply(s);
		pick("3⃣"); // red's piece 3
		pick("↘️"); // jumps black's last piece
		expect(checkersRules.isOver(s)).toBe(true);
		expect(checkersRules.status(s)).toEqual({
			winner: "red",
			reason: "Captured every piece",
		});
	});

	it("whole games: picks, steps, jumps, kings and the end, as played by fixed choices", () => {
		for (const seed of [1, 2, 3]) {
			let next = seed;
			const choose = (n: number) => {
				next = (next * 1103515245 + 12345) % 2 ** 31;
				return next % n;
			};
			let state = checkersRules.setup(players);
			const pressed: string[] = [];
			for (
				let turn = 0;
				turn < 600 && !checkersRules.isOver(state);
				turn++
			) {
				const moves = checkersRules.moves(state);
				const move = moves[choose(moves.length)]!;
				pressed.push(move.button);
				state = move.apply(state);
			}
			expect({
				pressed: pressed.join(""),
				board: checkersRules.render(state),
				status: state.status,
			}).toMatchSnapshot();
		}
	});

	it("a selected piece offers no back move (picking another piece is the way back)", () => {
		let state = checkersRules.setup(players);
		const pick = checkersRules.moves(state)[0]!;
		state = pick.apply(state);
		expect(state.status.s).toBe("moveany");
		const buttons = checkersRules.moves(state).map((m) => m.button);
		const isPiece = (b: string) =>
			checkersTiles.interaction.pieces.includes(b);
		// the piece picked isn't offered again, but another piece is
		expect(buttons).not.toContain(pick.button);
		expect(buttons.some((b) => b !== pick.button && isPiece(b))).toBe(true);
	});
});

describe("ultimate tic tac toe", () => {
	it("a move changes the state it is applied to, not the one it was listed on", () => {
		let state = ultimateTicTacToeRules.setup(players);
		// pick the first small board, then play its first square
		state = ultimateTicTacToeRules.moves(state)[0]!.apply(state);
		const listed = structuredClone(state);
		const move = ultimateTicTacToeRules.moves(listed)[0]!;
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
	it("tic tac toe keeps its joke alias, mojibake and all", () => {
		expect(ticTacToeCommand.aliases).toContain("tick tack toâ€™");
	});
});
