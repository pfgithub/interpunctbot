// Fun: small commands for members, from reminders to jokes. Games are their own feature.

import type { Feature } from "../../framework";
import type { ReadyTime } from "../../framework/ready-time";
import type { ProcessStats } from "../../../observability/stats-ipc";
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
import { members, statsCommand, userinfo, userinfoAction } from "./info";
import { minesweeper, newBoard } from "./minesweeper";
import { docsPages } from "./docs";
import {
	cancelReminder,
	canceledReminder,
	dropReminder,
	reminder,
	reminders,
	remindAbout,
	remindAboutRoute,
	remindme,
	remindersPage,
	snoozable,
	snoozeReminder,
	undoCancel,
} from "./remindme";

/**
 * `readyTime`: when the bot became ready, for the uptime `ip!stats` shows; `processStats`:
 * the bot processes' counts it shows.
 */
export function fun({
	readyTime,
	processStats,
}: {
	readyTime: ReadyTime;
	processStats: ProcessStats;
}): Feature {
	return {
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
			reminders,
			members,
			userinfo,
			statsCommand(readyTime, processStats),
			minesweeper,
			evalCommand,
		],
		timedEvents: [reminder, snoozable, canceledReminder],
		routes: [
			cancelReminder,
			undoCancel,
			dropReminder,
			remindersPage,
			snoozeReminder,
			remindAboutRoute,
			newBoard,
		],
		messageCommands: [remindAbout],
		userCommands: [userinfoAction],
		docsPages,
	};
}
export { en as stringsEn } from "./strings.en";
