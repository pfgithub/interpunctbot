// Paper soccer's text command (`ip!papersoccer`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const paperSoccerCommand: GameCommand = {
	name: "papersoccer",
	docs: {
		path: "/help/fun/papersoccer",
		description: (t) => t.games.paperSoccer.docs.description,
		examples: [],
	},
	aliases: [
		"paper soccer",
		"paper football",
		"paperfootball",
		"soccer",
		"football",
	],
};
