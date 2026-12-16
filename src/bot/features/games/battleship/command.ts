// Battleship's text command (`ip!battleship`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const battleshipCommand: GameCommand = {
	name: "battleship",
	docs: {
		path: "/help/fun/battleship",
		description: (t) => t.games.battleship.docs.description,
		extendedDescription: (t) => t.games.battleship.docs.extendedDescription,
		examples: (t) => t.games.battleship.docs.examples,
	},
	aliases: ["bs"],
	ignoreRest: true,
};
