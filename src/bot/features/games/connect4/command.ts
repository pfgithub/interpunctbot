// Connect 4's text command (`ip!connect4`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const connectFourCommand: Command = gameCommand({
	name: "connect4",
	docs: {
		path: "/help/fun/connect4",
		usage: "connect4",
		description:
			"Start a game of connect 4 against another member. Press a column number to drop your piece. Get 4 in a row in any direction, including diagonally, to win.",
		examples: [
			{
				in: "connect4",
				out: "{Bold|Connect 4}\n{Atmention|alice} wants to play. Anyone can join. (with Join, Cancel and Rules buttons)",
			},
			{
				custom: "Rules:\n{ExampleBotMessage|Try to get 4 in a row in any direction, including diagonal. (only you see it)}",
			},
		],
	},
	aliases: ["connect 4", "conn4"],
	ignoreRest: true,
});
