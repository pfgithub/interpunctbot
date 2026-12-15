// Ultimate tic tac toe's text command (`ip!ultimatetictactoe`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const ultimateTicTacToeCommand: Command = gameCommand({
	name: "ultimatetictactoe",
	docs: {
		path: "/help/fun/ultimatetictactoe",
		usage: "ultimatetictactoe",
		description:
			"Start a game of ultimate tic tac toe: nine small boards inside one big one. On your turn, pick a board (if you have a choice), then a square on it. Three in a row on a small board wins that board, and three won boards in a row win the game. The square you play on decides which board your opponent plays on next. The text command also answers to uttt and ultimate tic tac toe. {Link|https://mathwithbaddrawings.com/2013/06/16/ultimate-tic-tac-toe/|Full rules with pictures}",
		examples: [
			{
				custom: "After joining:\n{ExampleBotMessage|{Bold|Ultimate Tic Tac Toe}\n{Atmention|alice}'s turn (❎) (with board buttons 1–9)}",
			},
			{
				custom: "Rules:\n{ExampleBotMessage|The four rules and a More Help link button to this page}",
			},
		],
	},
	aliases: [
		"ultimate tic tac toe",
		"ultimate tictactoe",
		"uttt",
		"bigtictactoe",
		"big tic tac toe",
		"big tictactoe",
		"ultimate knotsandcrosses",
		"ultimateknotsandcrosses",
		"ultimate knots and crosses",
		"big knotsandcrosses",
		"bigknotsandcrosses",
		"big knots and crosses",
	],
});
