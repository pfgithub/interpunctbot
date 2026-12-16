// Checkers as a button game (rules.ts has the rules and the board).

import { GAVE_UP_REASON } from "../shared/game";
import { GAME_KINDS } from "../shared/kinds";
import { giveUpButton, rulesButton } from "../shared/buttons";
import { boardGame, moreHelp, moveButton } from "../shared/board-game";
import * as rules from "./rules";

const PIECES = [..."123456789ABC"];

export const [checkers, checkersLobby] = boardGame({
	kind: GAME_KINDS.checkers,
	game: rules.checkersRules,
	title: "Checkers",
	goal: "Capture all your opponent's pieces.",
	players: (s) => [s.players.red.id, s.players.black.id],
	marks: () => [rules.tileset.red.blank, rules.tileset.black.blank],
	hint(s) {
		if (s.status.s === "jump")
			return "Press an arrow to jump again with the same piece.";
		if (s.status.s === "moveany")
			return "Press an arrow to move the piece, or another number to pick another piece.";
		return "Press a piece's number to pick it, then an arrow to move it.";
	},
	rules: () => [
		"Try to capture all your opponent's pieces.",
		[moreHelp("http://www.darkfish.com/checkers/rules.html")],
	],
	board(moves) {
		// i is 0 to 11, a piece
		if (!moves) return [[rulesButton()]];
		const ts = rules.tileset.interaction;
		const piece = (i: number) =>
			moveButton(moves, ts.pieces[i]!, PIECES[i]!);
		return [
			[
				moveButton(moves, ts.arrows.ul, "↖"),
				moveButton(moves, ts.arrows.ur, "↗"),
				rulesButton(),
			],
			[
				moveButton(moves, ts.arrows.dl, "↙"),
				moveButton(moves, ts.arrows.dr, "↘"),
				giveUpButton(),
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
