// Rock paper scissors's text command (`ip!rock_paper_scissors`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const rockPaperScissorsCommand: GameCommand = {
	name: "rock_paper_scissors",
	docs: {
		path: "/help/fun/rock_paper_scissors",
		description: (t) => t.games.rockPaperScissors.docs.description,
		examples: [],
	},
	aliases: ["rps", "rock paper scissors"],
	always: true,
};
