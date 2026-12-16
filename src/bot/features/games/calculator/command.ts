// The calculator's text command (`ip!calculator`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const calculatorCommand: GameCommand = {
	name: "calculator",
	docs: {
		path: "/help/fun/calculator",
		description: (t) => t.games.calculator.docs.description,
		examples: (t) => t.games.calculator.docs.examples,
	},
};
