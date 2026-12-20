// Connect 4 as a button game (rules.ts has the rules and the board).

import { GAME_KINDS } from "../shared/kinds";
import { giveUpButton, rulesButton } from "../shared/buttons";
import { boardGame, moveButton } from "../shared/board-game";
import * as rules from "./rules";
import { fixedText } from "../../../framework";
import { drawn } from "../shared/text";

export const [connectFour, connectFourLobby, connectFourStage] = boardGame({
	kind: GAME_KINDS.connect4,
	game: rules.connectFourRules,
	title: (t) => t.games.connectFour.title,
	goal: (t) => t.games.connectFour.goal,
	players: (s) => [s.players.r.id, s.players.y.id],
	seat: (s) =>
		s.status.s === "playing" ? (s.turn === "r" ? 0 : 1) : undefined,
	marks: () => [drawn(rules.tileset.r), drawn(rules.tileset.y)],
	hint: (_, t) => t.games.connectFour.hint,
	rules: (_, t) => [t.games.connectFour.rules, []],
	board(moves, _, t) {
		// i is 0 to 6, a column
		if (!moves) return [[rulesButton(t)]];
		const ts = rules.tileset;
		const n = (i: number) =>
			moveButton(moves, ts.buttons[i]!, fixedText(String(i + 1)));
		return [
			[n(0), n(1), n(2), n(3)],
			[n(4), n(5), n(6)],
			[rulesButton(t), giveUpButton(t)],
		];
	},
	giveUp(s, winner, reason) {
		s.status = {
			s: "winner",
			winner: winner === 0 ? s.players.r : s.players.y,
			reason,
			gaveUp: true,
		};
	},
});
