// Infinite tic tac toe's text command (`ip!infinitetictactoe`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const infiniteTicTacToeCommand: Command = gameCommand({
	name: "infinitetictactoe",
	docs: {
		path: "/help/fun/infinitetictactoe",
		usage: "infinitetictactoe",
		description:
			"Start a game of tic tac toe on an endless board against another member. Get three in a row to win. You can only play in the 3×3 area around the last move, and the square you play on becomes the center for the next turn. There is no Give Up button. The text command also answers to ittt.",
		examples: [
			{
				in: "infinitetictactoe",
				out: "{Bold|Infinite Tic Tac Toe}\n{Atmention|alice} wants to play. Anyone can join. (with Join, Cancel and Rules buttons)",
			},
			{
				custom: "Rules:\n{ExampleBotMessage|Try to get three in a row. The place you go becomes the center for next turn.}",
			},
		],
	},
	aliases: ["ittt", "infinite tictactoe", "infinite tic tac toe"],
	ignoreRest: true,
});
