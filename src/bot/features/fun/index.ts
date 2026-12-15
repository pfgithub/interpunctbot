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
	nowPlaying,
	snek,
	vdb,
} from "./jokes";
import { ping, pong } from "./ping";
import { bubblewrap, needle } from "./spoilers";
import { small, tiny } from "./text";
import { color, time } from "./tools";
import { evalCommand } from "./eval";
import { members, stats, userinfo } from "./info";
import { minesweeper } from "./minesweeper";
import { funPages } from "./docs";
import { reminder, remindme } from "./remindme";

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
		nowPlaying,
		acceptAll,
		tiny,
		small,
		vdb,
		inspirobot,
		cube,
		snek,
		remindme,
		members,
		userinfo,
		stats,
		minesweeper,
		evalCommand,
	],
	timedEvents: [reminder],
	docsPages: funPages,
};
