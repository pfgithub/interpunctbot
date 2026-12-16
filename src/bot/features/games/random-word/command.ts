// Random word's text command (`ip!randomword`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const randomWordCommand: GameCommand = {
	name: "randomword",
	docs: {
		path: "/help/fun/randomword",
		description: (t) => t.games.randomWord.docs.description,
		examples: (t) => t.games.randomWord.docs.examples,
	},
	aliases: ["random word", "randword", "rw"],
};
