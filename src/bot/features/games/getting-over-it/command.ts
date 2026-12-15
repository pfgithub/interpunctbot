// Getting over it (goi)'s text command (`ip!goi`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const gettingOverItCommand: Command = gameCommand({
	name: "goi",
	docs: {
		path: "/help/fun/goi",
		usage: "goi",
		description:
			"Play a text version of Getting Over It with Bennett Foddy on your own. Press the arrows to climb. Each move has a random outcome, and the last five things that happened show on the message. Only the member who started the game can press its buttons. {Interpunct} needs Use External Emojis in the channel.",
		extendedDescription:
			'{Heading|Common problems}\n- "I need permission to `use external emojis` here to play goi" → give {Interpunct} Use External Emojis in that channel.',
		examples: [
			{
				in: "goi",
				out: "{Bold|Getting Over It with Bennett Foddy} (the first level, with ← ↑ → buttons)",
			},
			{
				custom: "Someone else presses a button:\n{ExampleBotMessage|Only the player who started this game can press its buttons. (only they see it)}",
			},
		],
	},
});
