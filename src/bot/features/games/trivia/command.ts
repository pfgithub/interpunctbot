// Trivia's text command (`ip!trivia`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const triviaCommand: Command = gameCommand({
	name: "trivia",
	docs: {
		path: "/help/fun/trivia",
		usage: "trivia",
		description:
			"Ask a multiple-choice trivia question; answer with a reaction within 20 seconds. Questions come from opentdb.com. Anyone in the channel can answer by reacting with the answer's letter; reacting again changes your answer. After 20 seconds, {Interpunct} shows the correct answer and mentions everyone who got it right, fastest first. {Interpunct} needs Add Reactions and Manage Messages in the channel.",
		extendedDescription:
			'{Heading|Common problems}\n- "I need permission to `add reactions` here to play trivia" or "…`manage messages` here to remove people\'s reactions in trivia" → give {Interpunct} those permissions in the channel.\n- "Couldn\'t get a trivia question right now. Try again in a few seconds." → wait a few seconds: opentdb.com limits how often it answers.',
		examples: [
			{
				in: "trivia",
				out: "Trivia questions from <https://opentdb.com/>\n{Bold|Category}: Science & Nature\n{Bold|Difficulty}: easy\n(then the question and the answers; at the end)\n{Bold|Correct Answer}: 🇨 - Water\n{Bold|Winners}: {Atmention|bob} and {Atmention|alice}",
			},
		],
	},
});
