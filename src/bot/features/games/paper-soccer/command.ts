// Paper soccer's text command (`ip!papersoccer`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const paperSoccerCommand: Command = gameCommand({
	name: "papersoccer",
	docs: {
		path: "/help/fun/papersoccer",
		usage: "papersoccer",
		description:
			"Start a game of paper soccer against another member. Move the ball one step at a time with the arrow buttons. One player wins by reaching the top of the board, the other the bottom; the Rules button says who plays toward which end. You can't move along a line that's already drawn. Landing where a line already is gives you another move, and getting the ball stuck loses. The text command also answers to paper football, soccer and football.",
		examples: [
			{
				custom: "After joining:\n{ExampleBotMessage|{Atmention|alice}'s turn (with arrow buttons, Rules and Give Up)}",
			},
			{
				custom: "Bob presses Give Up:\n{ExampleBotMessage|{Atmention|alice} won.}",
			},
		],
	},
	aliases: [
		"paper soccer",
		"paper football",
		"paperfootball",
		"soccer",
		"football",
	],
});
