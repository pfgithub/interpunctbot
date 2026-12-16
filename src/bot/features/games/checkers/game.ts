// Checkers as a button game (rules.ts has the rules and the board).

import { GAVE_UP_REASON } from "../shared/game";
import { GAME_KINDS } from "../shared/kinds";
import { giveUpButton, rulesButton } from "../shared/buttons";
import { boardGame, moreHelp, moveButton } from "../shared/board-game";
import * as rules from "./rules";
import { fixedText } from "../../../framework";
import { drawn } from "../shared/text";

const PIECES = [..."123456789ABC"];

export const [checkers, checkersLobby] = boardGame({
	kind: GAME_KINDS.checkers,
	game: rules.checkersRules,
	title: (t) => t.games.checkers.title,
	goal: (t) => t.games.checkers.goal,
	players: (s) => [s.players.red.id, s.players.black.id],
	marks: () => [
		drawn(rules.tileset.red.blank),
		drawn(rules.tileset.black.blank),
	],
	hint(s, t) {
		if (s.status.s === "jump") return t.games.checkers.hintJump;
		if (s.status.s === "moveany") return t.games.checkers.hintMoveAny;
		return t.games.checkers.hintPick;
	},
	rules: (_, t) => [
		t.games.checkers.rules,
		[moreHelp(t, "http://www.darkfish.com/checkers/rules.html")],
	],
	board(moves, _, t) {
		// i is 0 to 11, a piece
		if (!moves) return [[rulesButton(t)]];
		const ts = rules.tileset.interaction;
		// a piece's label is the number (or letter) its emoji on the board shows
		const piece = (i: number) =>
			moveButton(moves, ts.pieces[i]!, fixedText(PIECES[i]!));
		return [
			[
				moveButton(moves, ts.arrows.ul, fixedText("↖")),
				moveButton(moves, ts.arrows.ur, fixedText("↗")),
				rulesButton(t),
			],
			[
				moveButton(moves, ts.arrows.dl, fixedText("↙")),
				moveButton(moves, ts.arrows.dr, fixedText("↘")),
				giveUpButton(t),
			],
			[piece(0), piece(1), piece(2), piece(3)],
			[piece(4), piece(5), piece(6), piece(7)],
			[piece(8), piece(9), piece(10), piece(11)],
		];
	},
	giveUp(s, winner) {
		if (s.status.s === "winner") return;
		s.status = {
			s: "winner",
			reason: GAVE_UP_REASON,
			gaveUp: true,
			winner:
				s.players.red.id === winner ? s.players.red : s.players.black,
		};
		rules.updateOverlay(s);
	},
});
