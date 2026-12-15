// Fun: small commands for members, from reminders to jokes. Games are their own feature.

import type { Feature } from "../../framework";
import type { ReadyTime } from "../../ready-time";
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
import { members, statsCommand, userinfo } from "./info";
import { minesweeper } from "./minesweeper";
import { funPages } from "./docs";
import { reminder, remindme } from "./remindme";

/** `readyTime`: when the bot became ready, for the uptime `ip!stats` shows. */
export const fun = ({ readyTime }: { readyTime: ReadyTime }): Feature => ({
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
		statsCommand(readyTime),
		minesweeper,
		evalCommand,
	],
	timedEvents: [reminder],
	docsPages: funPages,
});
