// Ultimate tic tac toe as a button game (rules.ts has the rules and the board).

import { GAVE_UP_REASON } from "../shared/game";
import { docsUrl } from "../../../framework";
import { GAME_KINDS } from "../shared/kinds";
import { giveUpButton, rulesButton } from "../shared/buttons";
import { boardGame, moreHelp, moveButton } from "../shared/board-game";
import * as rules from "./rules";
import { ultimateTicTacToeCommand } from "./command";

export const [ultimateTicTacToe, ultimateTicTacToeLobby] = boardGame({
	kind: GAME_KINDS.ultimatetictactoe,
	game: rules.ultimateTicTacToeRules,
	title: "Ultimate Tic Tac Toe",
	goal: "Win three small boards in a row.",
	players: (s) => [s.players.x.id, s.players.o.id],
	marks: () => [rules.tileset.x, rules.tileset.o],
	hint(s) {
		if (s.status.s !== "playing" || s.status.board === "pick")
			return "Press a board's number to pick the board to play in.";
		const square =
			"Press a square's number to play in the board outlined in yellow.";
		return s.status.back
			? `${square} Other board picks another one.`
			: square;
	},
	rules: () => [
		"- On your turn, select which board to play on (if you have a choice) and then play your x/o.\n" +
			"- When you get 3 in a row on a small board, you win that board.\n" +
			"- To win the game, win 3 small boards in a row (up/down, left/right, or diagonal)\n" +
			"- The square you play on determines which board your opponent must play on next.",
		[moreHelp(docsUrl(ultimateTicTacToeCommand.docs.path))],
	],
	board(moves, playing) {
		if (!moves) return [[rulesButton()]];
		const ts = rules.tileset;
		const status = playing.state.status;
		const picking = status.s === "playing" && status.board === "pick";
		const style = picking ? "primary" : "secondary";
		// i is 0 to 8, a square of the board
		const n = (i: number) =>
			moveButton(moves, ts.buttons[i]!, String(i + 1), style);
		return [
			[n(0), n(1), n(2)],
			[n(3), n(4), n(5)],
			[n(6), n(7), n(8)],
			[
				moveButton(moves, ts.backbtn, "Other board", "primary"),
				rulesButton(),
				giveUpButton(),
			],
		];
	},
	giveUp(s, winner) {
		if (s.status.s !== "playing") return;
		s.status = {
			s: "winner",
			winner: s.players.x.id === winner ? s.players.x : s.players.o,
			reason: GAVE_UP_REASON,
			gaveUp: true,
		};
	},
});
