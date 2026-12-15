// src/bot/features/games/*/rules.ts: the board games' rules, without Discord.

import { describe, expect, it } from "vitest";
import { checkersRules } from "../../../src/bot/features/games/checkers/rules";
import {
	forEachTile,
	tileAt,
} from "../../../src/bot/features/games/shared/grid";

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
		expect(checkersRules.render(s)).toContain(
			"=== <@red> won! (Captured every piece) ===",
		);
	});
});
