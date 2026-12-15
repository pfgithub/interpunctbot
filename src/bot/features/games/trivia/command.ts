// Trivia's text command (`ip!trivia`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const triviaCommand: GameCommand = {
	name: "trivia",
	docs: {
		path: "/help/fun/trivia",
		description:
			"Ask a multiple-choice trivia question; answer with a reaction within 20 seconds. Questions come from opentdb.com. Anyone in the channel can answer by reacting with the answer's letter; reacting again changes your answer. After 20 seconds, {Interpunct} shows the correct answer and mentions everyone who got it right, fastest first. {Interpunct} needs Add Reactions and Manage Messages in the channel.",
		extendedDescription:
			'{Heading|Common problems}\n- "I need permission to `add reactions` here to play trivia" or "…`manage messages` here to remove people\'s reactions in trivia" → give {Interpunct} those permissions in the channel.\n- "Couldn\'t get a trivia question right now. Try again in a few seconds." → wait a few seconds: opentdb.com limits how often it answers.',
		examples: ["trivia"],
	},
};
