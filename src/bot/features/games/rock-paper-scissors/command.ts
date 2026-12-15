// Rock paper scissors's text command (`ip!rock_paper_scissors`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const rockPaperScissorsCommand: GameCommand = {
	name: "rock_paper_scissors",
	docs: {
		path: "/help/fun/rock_paper_scissors",
		description:
			"Start a game of rock paper scissors; the first member to pick plays against you. Both players pick rock, paper or scissors with the buttons. Picks stay hidden until both players have picked, and you can't change yours. You need a second member: you can't play against yourself. It works even when fun is turned off in {Command|settings}. The text command also answers to rps.",
		examples: [],
	},
	aliases: ["rps", "rock paper scissors"],
	always: true,
};
