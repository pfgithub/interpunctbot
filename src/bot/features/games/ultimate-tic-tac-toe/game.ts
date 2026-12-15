// Ultimate tic tac toe as a button game (rules.ts has the rules and the board).

import { GAME_KINDS } from "../shared/kinds";
import { btn, err, rulesButton } from "../shared/button-games";
import { boardGame, moreHelp, moveButton } from "../shared/board-game";
import * as rules from "./rules";

export const [ultimateTicTacToe, ultimateTicTacToeLobby] = boardGame({
	kind: GAME_KINDS.ultimatetictactoe,
	game: rules.ultimateTicTacToeRules,
	title: "Ultimate Tic Tac Toe",
	goal: "Win three small boards in a row.",
	players: (s) => [s.players.x.id, s.players.o.id],
	rules: () => [
		"- On your turn, select which board to play on (if you have a choice) and then play your x/o.\n" +
			"- When you get 3 in a row on a small board, you win that board.\n" +
			"- To win the game, win 3 small boards in a row (up/down, left/right, or diagonal)\n" +
			"- The square you play on determines which board your opponent must play on next.",
		[moreHelp("https://interpunct.info/help/fun/ultimatetictactoe")],
	],
	board(moves, rendered, playing) {
		// render returns the board
		if (!moves) return [rendered[0]!, [[rulesButton()]]];
		const ts = rules.tileset.tiles;
		const status = playing.state.status;
		const picking = status.s === "playing" && status.board === "pick";
		const style = picking ? "primary" : "secondary";
		// i is 0 to 8, a square of the board
		const n = (i: number) =>
			moveButton(moves, ts.buttons[i]!, String(i + 1), style);
		return [
			rendered[0]!,
			[
				[n(0), n(1), n(2)],
				[n(3), n(4), n(5)],
				[n(6), n(7), n(8)],
				[
					moveButton(moves, ts.backbtn, "⎌", "primary"),
					rulesButton(),
					btn("give_up", "Give Up", "deny"),
				],
			],
		];
	},
	giveUp(by, playing) {
		const s = playing.state;
		if (s.status.s !== "playing" || s.players[s.status.turn].id !== by)
			return err("You can't do that.");
		s.status = {
			s: "winner",
			winner: s.players[s.status.turn === "x" ? "o" : "x"],
			reason: "Other player gave up",
			gaveUp: true,
		};
		return { state: playing };
	},
});
