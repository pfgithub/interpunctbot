// The circle game's text command (`ip!circlegame`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const circleGameCommand: GameCommand = {
	name: "circlegame",
	docs: {
		path: "/help/fun/circlegame",
		description:
			"Start a circle game: take turns removing circles, and whoever takes the last one wins. The board has rows of 1 to 5 circles. On your turn, take circles from one row: the number on a button is how many you take. The text command also answers to circle game.",
		examples: ["circlegame"],
	},
	aliases: ["circle game"],
};
