// Infinite tic tac toe's text command (`ip!infinitetictactoe`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const infiniteTicTacToeCommand: GameCommand = {
	name: "infinitetictactoe",
	docs: {
		path: "/help/fun/infinitetictactoe",
		description:
			"Start a game of tic tac toe on an endless board against another member. Get three in a row to win. You can only play in the 3×3 area around the last move, and the square you play on becomes the center for the next turn. There is no Give Up button. The text command also answers to ittt.",
		examples: ["infinitetictactoe"],
	},
	aliases: ["ittt", "infinite tictactoe", "infinite tic tac toe"],
	ignoreRest: true,
};
