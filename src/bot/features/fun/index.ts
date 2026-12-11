// Fun: small commands for members, from reminders to jokes. Games are their own feature.

import type { Feature } from "../../framework";
import { evalCommands } from "./eval";
import { infoCommands } from "./info";
import { minesweeperCommands } from "./minesweeper";
import { funPages } from "./pages";
import { reminder, remindmeCommands } from "./remindme";
import { simpleCommands } from "./simple";

export const fun: Feature = {
	name: "fun",
	commands: [
		...simpleCommands,
		...remindmeCommands,
		...infoCommands,
		...minesweeperCommands,
		...evalCommands,
	],
	timedEvents: [reminder],
	docsPages: funPages,
};
