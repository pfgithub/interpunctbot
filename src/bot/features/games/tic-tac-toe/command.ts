// Tic tac toe's text command (`ip!tictactoe`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const ticTacToeCommand: GameCommand = {
	name: "tictactoe",
	docs: {
		path: "/help/fun/tictactoe",
		description:
			"Start a game of tic tac toe against another member. Get three in a row (across, down or diagonally) to win; a full board with no three in a row is a tie. The text command also answers to ttt and tic tac toe.",
		examples: ["tictactoe"],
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
};
