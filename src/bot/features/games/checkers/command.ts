// The checkers text command (`ip!checkers`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const checkersCommand: GameCommand = {
	name: "checkers",
	docs: {
		path: "/help/fun/checkers",
		description: (t) => t.games.checkers.docs.description,
		examples: [],
	},
	ignoreRest: true,
};
