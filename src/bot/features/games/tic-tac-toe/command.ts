// Tic tac toe's text command (`ip!tictactoe`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const ticTacToeCommand: GameCommand = {
	name: "tictactoe",
	docs: {
		path: "/help/fun/tictactoe",
		description: (t) => t.games.ticTacToe.docs.description,
		examples: (t) => t.games.ticTacToe.docs.examples,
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
