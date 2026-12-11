// Fun: small commands for members, from reminders to jokes. Games are their own feature.

import type { Feature } from "../../framework";
import { evalCommands } from "./eval";
import { infoCommands } from "./info";
import { minesweeperCommands } from "./minesweeper";
import { funPages } from "./pages";
import { reminder, remindmeCommands } from "./remindme";
import { simpleCommands } from "./simple";
import { stylesCommands, stylesElements, stylesRoutes } from "./styles";

export const fun: Feature = {
	name: "fun",
	commands: [
		...simpleCommands,
		...remindmeCommands,
		...infoCommands,
		...minesweeperCommands,
		...evalCommands,
		// hidden: samples of every message style, for the owner (styles/index.ts)
		...stylesCommands,
	],
	routes: stylesRoutes,
	elements: stylesElements,
	timedEvents: [reminder],
	docsPages: funPages,
};
