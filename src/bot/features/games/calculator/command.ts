// The calculator's text command (`ip!calculator`) and its help page; /play starts it too.

import type { GameCommand } from "../shared/game-command";

export const calculatorCommand: GameCommand = {
	name: "calculator",
	docs: {
		path: "/help/fun/calculator",
		description:
			"Open a calculator you use with buttons. It does + - × ÷ and powers (xʸ); ± changes the sign, ⌫ deletes a digit and AC clears. From {SlashMention|play}, only you see it; the text command posts it in the channel, and only you can press its buttons.",
		examples: ["calculator"],
	},
};
