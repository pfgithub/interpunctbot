// Checkers as a button game (rules.ts has the rules and the board).

import { GAME_KINDS } from "../shared/kinds";
import { gameButton, rulesButton } from "../shared/buttons";
import { boardGame, moreHelp, moveButton } from "../shared/board-game";
import * as rules from "./rules";

const PIECES = [..."123456789ABC"];

export const [checkers, checkersLobby] = boardGame({
	kind: GAME_KINDS.checkers,
	game: rules.checkersRules,
	title: "Checkers",
	goal: "Capture all your opponent's pieces.",
	players: (s) => [s.players.red.id, s.players.black.id],
	rules: () => [
		"Try to capture all your opponent's pieces.",
		[moreHelp("http://www.darkfish.com/checkers/rules.html")],
	],
	board(moves, rendered) {
		// render returns the board; i is 0 to 11, a piece
		if (!moves) return [rendered, [[rulesButton()]]];
		const ts = rules.tileset.interaction;
		const piece = (i: number) =>
			moveButton(moves, ts.pieces[i]!, PIECES[i]!);
		return [
			rendered,
			[
				[
					moveButton(moves, ts.arrows.ul, "↖"),
					moveButton(moves, ts.arrows.ur, "↗"),
					rulesButton(),
				],
				[
					moveButton(moves, ts.arrows.dl, "↙"),
					moveButton(moves, ts.arrows.dr, "↘"),
					gameButton("give_up", "Give Up", "deny"),
				],
				[piece(0), piece(1), piece(2), piece(3)],
				[piece(4), piece(5), piece(6), piece(7)],
				[piece(8), piece(9), piece(10), piece(11)],
			],
		];
	},
	turn: (s) => (s.status.s === "winner" ? "" : s.players[s.status.turn].id),
	giveUp(s) {
		if (s.status.s === "winner") return;
		s.status = {
			s: "winner",
			reason: "Other p. gave up",
			gaveUp: true,
			winner: s.players[s.status.turn === "red" ? "black" : "red"],
		};
		rules.updateOverlay(s);
	},
});
