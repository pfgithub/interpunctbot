// Getting over it (goi)'s text command (`ip!goi`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const gettingOverItCommand: GameCommand = {
	name: "goi",
	docs: {
		path: "/help/fun/goi",
		description: (t) => t.games.gettingOverIt.docs.description,
		extendedDescription: (t) =>
			t.games.gettingOverIt.docs.extendedDescription,
		examples: (t) => t.games.gettingOverIt.docs.examples,
	},
};
