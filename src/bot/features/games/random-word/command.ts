// Random word's text command (`ip!randomword`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const randomWordCommand: Command = gameCommand({
	name: "randomword",
	docs: {
		path: "/help/fun/randomword",
		usage: "randomword",
		description:
			"Post a random word as an image; the first member to type it wins a trophy. You have 10 seconds, and capitalization doesn't matter. If nobody types it in time, {Interpunct} posts the word and wins. Trophies are counted until {Interpunct} restarts. A member with 5 trophies can spend them to choose the word: {SlashMention|play} with the game Random Word and a word (slash only, so nobody sees the word first). The text command also answers to rw, randword and random word.",
		examples: [
			{
				in: "randomword",
				out: "Quick, type the word! (with an image of the word; the first correct answer gets) Congrats {Atmention|owner}, you typed it first in 812ms. Here is your prize: 🏆",
			},
			{
				custom: "Nobody types it:\n{ExampleBotMessage|The word, then: Ha! I win\nMy trophy collection: 🏆}",
			},
		],
	},
	aliases: ["random word", "randword", "rw"],
});
