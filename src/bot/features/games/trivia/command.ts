// Trivia's text command (`ip!trivia`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const triviaCommand: GameCommand = {
	name: "trivia",
	docs: {
		path: "/help/fun/trivia",
		description:
			"Ask a multiple-choice trivia question; press your answer within 20 seconds. Questions come from opentdb.com. Anyone in the channel can answer with the answer buttons. Only you see what you picked, and pressing another answer changes it. When the time is up, {Interpunct} shows the correct answer, how many picked each answer, and everyone who got it right, fastest first.",
		extendedDescription:
			'{Heading|Common problems}\n- "This question has closed." → The time was up, or {Interpunct} restarted. Start another question.\n- "Couldn\'t get a trivia question right now. Try again in a few seconds." → wait a few seconds: opentdb.com limits how often it answers.',
		examples: ["trivia"],
	},
};
