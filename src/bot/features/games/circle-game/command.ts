// The circle game's text command (`ip!circlegame`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const circleGameCommand: GameCommand = {
	name: "circlegame",
	docs: {
		path: "/help/fun/circlegame",
		description: (t) => t.games.circleGame.docs.description,
		examples: (t) => t.games.circleGame.docs.examples,
	},
	aliases: ["circle game"],
};
