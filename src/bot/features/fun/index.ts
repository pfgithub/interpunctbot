// Fun: small commands for members, from reminders to jokes. Games are their own feature.

import type { Feature } from "../../framework";
import { award } from "./award";
import { inspirobot } from "./inspirobot";
import {
	acceptAll,
	botdev,
	cube,
	load,
	notdev,
	play,
	snek,
	vdb,
} from "./jokes";
import { ping, pong } from "./ping";
import { bubblewrap, needle } from "./spoilers";
import { small, tiny } from "./text";
import { color, time } from "./tools";
import { evalCommands } from "./eval";
import { infoCommands } from "./info";
import { minesweeperCommands } from "./minesweeper";
import { funPages } from "./pages";
import { reminder, remindmeCommands } from "./remindme";

export const fun: Feature = {
	name: "fun",
	commands: [
		ping,
		pong,
		needle,
		bubblewrap,
		award,
		botdev,
		notdev,
		load,
		time,
		color,
		play,
		acceptAll,
		tiny,
		small,
		vdb,
		inspirobot,
		cube,
		snek,
		...remindmeCommands,
		...infoCommands,
		...minesweeperCommands,
		...evalCommands,
	],
	timedEvents: [reminder],
	docsPages: funPages,
};
