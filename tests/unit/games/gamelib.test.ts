// src/bot/features/games/gamelib: the board games' rules, without Discord.

import { describe, expect, it } from "vitest";
import { checkers } from "../../../src/bot/features/games/gamelib/checkers";
import {
	boardForEach,
	boardGet,
} from "../../../src/bot/features/games/gamelib/gamelib";

describe("checkers", () => {
	it("a win by taking the last piece says so", () => {
		const s = checkers.setup([{ id: "red" }, { id: "black" }]);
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
			checkers
				.getMoves(s)
				.find((m) => m.button === button)!
				.apply(s);
		pick("3⃣"); // red's piece 3
		pick("↘️"); // jumps black's last piece
		expect(checkers.checkGameOver(s)).toBe(true);
		expect(checkers.render(s)[0]).toContain(
			"=== <@red> won! (Captured every piece) ===",
		);
	});
});
