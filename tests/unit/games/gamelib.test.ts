// src/bot/features/games/*/rules.ts: the board games' rules, without Discord.

import { describe, expect, it } from "vitest";
import { checkersRules } from "../../../src/bot/features/games/checkers/rules";
import {
	boardForEach,
	boardGet,
} from "../../../src/bot/features/games/shared/board";

describe("checkers", () => {
	it("a win by taking the last piece says so", () => {
		const s = checkersRules.setup([{ id: "red" }, { id: "black" }]);
		boardForEach(s.board, (tile) => {
			tile.piece = undefined;
		});
		boardGet(s.board, 2, 1)!.piece = {
			color: "red",
			number: 2,
			king: false,
		};
		boardGet(s.board, 3, 2)!.piece = {
			color: "black",
			number: 0,
			king: false,
		};
		const pick = (button: string) =>
			checkersRules
				.getMoves(s)
				.find((m) => m.button === button)!
				.apply(s);
		pick("3⃣"); // red's piece 3
		pick("↘️"); // jumps black's last piece
		expect(checkersRules.checkGameOver(s)).toBe(true);
		expect(checkersRules.render(s)[0]).toContain(
			"=== <@red> won! (Captured every piece) ===",
		);
	});
});
