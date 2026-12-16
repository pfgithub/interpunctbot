// Ultimate tic tac toe's text command (`ip!ultimatetictactoe`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const ultimateTicTacToeCommand: GameCommand = {
	name: "ultimatetictactoe",
	docs: {
		path: "/help/fun/ultimatetictactoe",
		description: (t) => t.games.ultimateTicTacToe.docs.description,
		examples: [],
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
};
