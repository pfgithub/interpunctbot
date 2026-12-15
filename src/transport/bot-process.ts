// Which bot process this is. A bot process has several shards (INTERPUNCT_BOT_PROCESS="i/n":
// the shards with id % n == i, so process i has shard i); the launcher (src/launcher.ts)
// starts n of them.

import { env } from "../env";

/** This bot process's index and the number of bot processes: INTERPUNCT_BOT_PROCESS="i/n". */
export function botProcess(): { index: number; count: number } {
	const m = /^(\d+)\/(\d+)$/.exec(env.botProcess ?? "");
	if (!m) return { index: 0, count: 1 };
	// both groups are non-optional
	return { index: +m[1]!, count: +m[2]! };
}

/** This process's index among the bot processes. */
export function processIndex(): number {
	return botProcess().index;
}

/** Whether this process runs once-per-bot jobs (it has shard 0). */
export function isFirstProcess(): boolean {
	return botProcess().index === 0;
}
