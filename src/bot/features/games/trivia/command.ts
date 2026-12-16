// Trivia's text command (`ip!trivia`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const triviaCommand: GameCommand = {
	name: "trivia",
	docs: {
		path: "/help/fun/trivia",
		description: (t) => t.games.trivia.docs.description,
		extendedDescription: (t) => t.games.trivia.docs.extendedDescription,
		examples: (t) => t.games.trivia.docs.examples,
	},
};
