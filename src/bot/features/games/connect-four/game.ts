// Connect 4 as a button game (rules.ts has the rules and the board).

import { GAVE_UP_REASON } from "../shared/game";
import { GAME_KINDS } from "../shared/kinds";
import { giveUpButton, rulesButton } from "../shared/buttons";
import { boardGame, moveButton } from "../shared/board-game";
import * as rules from "./rules";

export const [connectFour, connectFourLobby] = boardGame({
	kind: GAME_KINDS.connect4,
	game: rules.connectFourRules,
	title: "Connect 4",
	goal: "Get four in a row, in any direction.",
	players: (s) => [s.players.r.id, s.players.y.id],
	marks: () => [rules.tileset.r, rules.tileset.y],
	hint: () => "Press a column's number to drop your piece into it.",
	rules: () => [rules.GOAL, []],
	board(moves) {
		// i is 0 to 6, a column
		if (!moves) return [[rulesButton()]];
		const ts = rules.tileset;
		const n = (i: number) =>
			moveButton(moves, ts.buttons[i]!, String(i + 1));
		return [
			[n(0), n(1), n(2), n(3)],
			[n(4), n(5), n(6)],
			[rulesButton(), giveUpButton()],
		];
	},
	giveUp(s, winner) {
		s.status = {
			s: "winner",
			winner: s.players.r.id === winner ? s.players.r : s.players.y,
			reason: GAVE_UP_REASON,
			gaveUp: true,
		};
	},
});
