// Infinite tic tac toe's text command (`ip!infinitetictactoe`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const infiniteTicTacToeCommand: GameCommand = {
	name: "infinitetictactoe",
	docs: {
		path: "/help/fun/infinitetictactoe",
		description: (t) => t.games.infiniteTicTacToe.docs.description,
		examples: (t) => t.games.infiniteTicTacToe.docs.examples,
	},
	aliases: ["ittt", "infinite tictactoe", "infinite tic tac toe"],
	ignoreRest: true,
};
