// Tic tac toe's text command (`ip!tictactoe`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const ticTacToeCommand: Command = gameCommand({
	name: "tictactoe",
	docs: {
		path: "/help/fun/tictactoe",
		usage: "tictactoe",
		description:
			"Start a game of tic tac toe against another member. Get three in a row (across, down or diagonally) to win; a full board with no three in a row is a tie. The text command also answers to ttt and tic tac toe.",
		examples: [
			{
				in: "tictactoe",
				out: "{Bold|Tic Tac Toe}\n{Atmention|alice} wants to play. Anyone can join. (with Join and Cancel buttons)",
			},
			{
				custom: "After a win:\n{ExampleBotMessage|{Atmention|alice} won! (Three in a row). Players: X {Atmention|alice}, O: {Atmention|bob}}",
			},
		],
	},
	aliases: [
		"knots and crosses",
		"knotsandcrosses",
		"tic tac toe",
		"ticktactoe",
		"tick tac toe",
		// a joke: the spelling and the mojibake apostrophe are deliberate
		"tick tack toâ€™",
		"ttt",
	],
});
