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
				out: "Quick, type the word! (with an image of the word; then) {Atmention|owner} typed it first, in 812ms, and gets a trophy.",
			},
			{
				custom: "Nobody types it:\n{ExampleBotMessage|The word, then: Nobody typed it in time, so I get the trophy.\nMy trophies since I restarted: 🏆}",
			},
		],
	},
	aliases: ["random word", "randword", "rw"],
});
