// The calculator's text command (`ip!calculator`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const calculatorCommand: Command = gameCommand({
	name: "calculator",
	docs: {
		path: "/help/fun/calculator",
		usage: "calculator",
		description:
			"Post a calculator you use with buttons. It does + − × ÷ and powers (xʸ); ± changes the sign, ⌫ deletes a digit and AC clears. Only you can press its buttons.",
		examples: [
			{
				in: "calculator",
				out: "A 0 display with number and operator buttons; pressing 1 2 + 3 = shows 12 + 3, then + 3 = 15",
			},
			{
				custom: "1 ÷ 0 =:\n{ExampleBotMessage|÷ 0 = Infinity}",
			},
		],
	},
});
