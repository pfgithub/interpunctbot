// Random word's text command (`ip!randomword`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const randomWordCommand: GameCommand = {
	name: "randomword",
	docs: {
		path: "/help/fun/randomword",
		description:
			"Post a random word as an image; the first member to type it wins a trophy. You have 10 seconds, and capitalization doesn't matter. The message says when the time is up. {Interpunct} answers under the picture with who typed it first, or, if nobody typed it in time, with the word, and wins the trophy itself. Trophies are counted until {Interpunct} restarts. A member with 5 trophies can spend them to choose the word: {SlashMention|play} with the game Random Word and a word (slash only, so nobody sees the word first). The text command also answers to rw, randword and random word.",
		examples: ["randomword"],
	},
	aliases: ["random word", "randword", "rw"],
};
