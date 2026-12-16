// Connect 4's text command (`ip!connect4`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const connectFourCommand: GameCommand = {
	name: "connect4",
	docs: {
		path: "/help/fun/connect4",
		description: (t) => t.games.connectFour.docs.description,
		examples: (t) => t.games.connectFour.docs.examples,
	},
	aliases: ["connect 4", "conn4"],
	ignoreRest: true,
};
