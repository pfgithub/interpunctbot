// The circle game's text command (`ip!circlegame`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const circleGameCommand: Command = gameCommand({
	name: "circlegame",
	docs: {
		path: "/help/fun/circlegame",
		usage: "circlegame",
		description:
			"Start a circle game: take turns removing circles, and whoever takes the last one wins. The board has rows of 1 to 5 circles. On your turn, take circles from one row: the number on a button is how many you take. The text command also answers to circle game.",
		examples: [
			{
				in: "circlegame",
				out: "{Bold|Circle Game}\n{Atmention|alice} wants to play. Anyone can join. (with Join and Cancel buttons)",
			},
			{
				custom: "After joining:\n{ExampleBotMessage|It's your turn {Atmention|alice}\nTry to be the last player to take a circle.}",
			},
			{
				custom: "A win:\n{ExampleBotMessage|{Atmention|alice} won! (Took the last circle). Players: {Atmention|alice}, {Atmention|bob}}",
			},
		],
	},
	aliases: ["circle game"],
});
