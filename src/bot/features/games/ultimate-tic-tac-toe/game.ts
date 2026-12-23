// Ultimate tic tac toe as a button game (rules.ts has the rules and the board).

import { fixedText } from "../../../framework";
import { GAME_KINDS } from "../shared/kinds";
import { boardGame, moveButton } from "../shared/board-game";
import { GAME_ACCENT, giveUpMenu } from "../shared/game";
import * as rules from "./rules";
import { drawn } from "../shared/text";

export const [
	ultimateTicTacToe,
	ultimateTicTacToeLobby,
	ultimateTicTacToeStage,
] = boardGame({
	kind: GAME_KINDS.ultimatetictactoe,
	game: rules.ultimateTicTacToeRules,
	title: (t) => t.games.ultimateTicTacToe.title,
	goal: (t) => t.games.ultimateTicTacToe.goal,
	players: (s) => [s.players.x.id, s.players.o.id],
	seat: (s) =>
		s.status.s === "playing" ? (s.status.turn === "x" ? 0 : 1) : undefined,
	marks: () => [drawn(rules.tileset.x), drawn(rules.tileset.o)],
	colors: [GAME_ACCENT.green, GAME_ACCENT.red],
	hint(s, t) {
		const u = t.games.ultimateTicTacToe;
		if (s.status.s !== "playing" || s.status.board === "pick")
			return u.hintPickBoard;
		return s.status.back ? u.hintPickSquareOrBack : u.hintPickSquare;
	},
	rules: (t) => t.games.ultimateTicTacToe.rules,
	board(moves, playing, t) {
		if (!moves) return [];
		const ts = rules.tileset;
		const status = playing.state.status;
		const picking = status.s === "playing" && status.board === "pick";
		const style = picking ? "primary" : "secondary";
		// i is 0 to 8, a square of the board
		const n = (i: number) =>
			moveButton(moves, ts.buttons[i]!, fixedText(String(i + 1)), style);
		return [
			[n(0), n(1), n(2)],
			[n(3), n(4), n(5)],
			[n(6), n(7), n(8)],
			[
				moveButton(
					moves,
					ts.backbtn,
					t.games.ultimateTicTacToe.otherBoard,
					"primary",
				),
				giveUpMenu(t),
			],
		];
	},
	giveUp(s, winner, reason) {
		if (s.status.s !== "playing") return;
		s.status = {
			s: "winner",
			winner: winner === 0 ? s.players.x : s.players.o,
			reason,
			gaveUp: true,
		};
	},
});
