// Connect 4's text command (`ip!connect4`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const connectFourCommand: GameCommand = {
	name: "connect4",
	docs: {
		path: "/help/fun/connect4",
		description:
			"Start a game of connect 4 against another member. Press a column number to drop your piece. Get 4 in a row in any direction, including diagonally, to win.",
		examples: ["connect4"],
	},
	aliases: ["connect 4", "conn4"],
	ignoreRest: true,
};
