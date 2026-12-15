// Checkers's text command (`ip!checkers`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const checkersCommand: Command = gameCommand({
	name: "checkers",
	docs: {
		path: "/help/fun/checkers",
		usage: "checkers",
		description:
			"Start a game of checkers against another member. Capture all your opponent's pieces to win. On your turn, press the number of the piece to move, then an arrow for the direction. The Rules button links to the full rules.",
		examples: [
			{
				custom: "After joining:\n{ExampleBotMessage|{Bold|Checkers}\n=== {Atmention|alice}'s turn === (the board, numbered piece buttons and arrow buttons)}",
			},
			{
				custom: "Give Up:\n{ExampleBotMessage|=== {Atmention|alice} won! (Other player gave up) ===}",
			},
		],
	},
	ignoreRest: true,
});
