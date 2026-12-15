// Battleship's text command (`ip!battleship`) and its help page; /play starts it too.

import type { Command } from "../../../framework";
import { gameCommand } from "../shared/game-command";

export const battleshipCommand: Command = gameCommand({
	name: "battleship",
	docs: {
		path: "/help/fun/battleship",
		usage: "battleship",
		description:
			"Start a game of battleship against another member: sink their ships before they sink yours. The text command also answers to bs.",
		extendedDescription:
			"{Heading|How to play}\n1. After someone joins, press Your board on the game. Only you see your board.\n2. Place each ship: pick a letter and a number, then press Place Ship.\n3. Press Ready.\n4. Take turns firing at the other player's board: pick a letter and a number, then press Fire!\n\nThe game message shows whose turn it is and what each shot hit, never where the ships are.\n\n{Heading|Common problems}\n- Your board doesn't show the other player's last shot → press ↻: only you see your board, so {Interpunct} can't update it until you press a button on it.",
		examples: [
			{
				in: "battleship",
				out: "{Bold|Battleship}\n{Atmention|alice} wants to play. Anyone can join. (with Join, Cancel and Rules buttons)",
			},
			{
				custom: "A shot:\n{ExampleBotMessage|{Atmention|alice} fired at B4: hit and sank the Destroyer!}",
			},
		],
	},
	aliases: ["bs"],
	ignoreRest: true,
});
