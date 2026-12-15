// ip!stats across the bot processes, over the IPC channel between the launcher
// (src/launcher.ts) and each bot process it forks: the bot process that runs the command asks
// the launcher, which asks every bot process for its counts and answers with all of them.
// Both sides are here, so the messages they exchange are in one place.

import type { ChildProcess } from "node:child_process";
import { logger } from "./log";

const log = logger("stats");

/** What one bot process reports for ip!stats. */
export type ProcessCounts = {
	shardIds: number[];
	guilds: number;
	users: number;
};

/**
 * What a bot process sends the launcher: a request for everyone's counts (`id` is the
 * asker's), and its own counts for a collection (`id` is the launcher's).
 */
type BotToLauncher =
	| { type: "stats-request"; id: number }
	| { type: "stats-reply"; id: number; counts: ProcessCounts };

/** What the launcher sends: collect your counts; and to the asker, everyone's. */
type LauncherToBot =
	| { type: "stats-collect"; id: number }
	| { type: "stats-result"; id: number; counts: ProcessCounts[] };

/** How long a bot process waits for the launcher's answer before using only its own counts. */
const ASK_TIMEOUT_MS = 5000;
/** How long the launcher waits for the bot processes' replies (less than ASK_TIMEOUT_MS). */
const COLLECT_TIMEOUT_MS = 3000;

// ---- in a bot process

let localCounts: (() => ProcessCounts) | undefined;
let nextRequest = 0;
const pending = new Map<number, (counts: ProcessCounts[]) => void>();

/** Sends to the launcher; nothing without one (a bot process run on its own). */
function toLauncher(msg: BotToLauncher): void {
	process.send?.(msg);
}

/** Answers the launcher's stats requests with this process's numbers (call once). */
export function answerStatsRequests(counts: () => ProcessCounts): void {
	localCounts = counts;
	if (!process.send) return;
	process.on("message", (msg: LauncherToBot) => {
		if (msg?.type === "stats-collect")
			toLauncher({ type: "stats-reply", id: msg.id, counts: counts() });
		else if (msg?.type === "stats-result") {
			pending.get(msg.id)?.(msg.counts);
			pending.delete(msg.id);
		}
	});
}

/**
 * Every bot process's counts (this one's only, without a launcher or when it doesn't
 * answer in time). After answerStatsRequests.
 */
export async function allProcessCounts(): Promise<ProcessCounts[]> {
	const counts = localCounts;
	if (!counts) throw new Error("answerStatsRequests wasn't called");
	if (!process.send) return [counts()];
	const id = nextRequest++;
	return await new Promise<ProcessCounts[]>((resolve) => {
		const timer = setTimeout(() => {
			pending.delete(id);
			resolve([counts()]);
		}, ASK_TIMEOUT_MS);
		pending.set(id, (all) => {
			clearTimeout(timer);
			resolve(all);
		});
		toLauncher({ type: "stats-request", id });
	});
}

/** The number of servers across every bot process; undefined if it can't be counted. */
export async function totalGuildCount(): Promise<number | undefined> {
	try {
		return (await allProcessCounts()).reduce((t, s) => t + s.guilds, 0);
	} catch (e) {
		log.warn("collecting the processes' counts failed", { err: e });
		return undefined;
	}
}

// ---- in the launcher

/**
 * The launcher's side: `botProcesses` are the running bot processes by index, and `listen`
 * takes each one's messages when it starts.
 */
export function createStatsCollector(
	botProcesses: ReadonlyMap<number, ChildProcess>,
): { listen: (index: number, child: ChildProcess) => void } {
	/** A request being answered: who asked, their id for it, and the replies so far. */
	type Collection = {
		from: number;
		id: number;
		replies: Map<number, ProcessCounts>;
		timer: NodeJS.Timeout;
	};
	const collecting = new Map<number, Collection>();
	let nextCollection = 0;
	const send = (child: ChildProcess | undefined, msg: LauncherToBot) =>
		child?.send(msg);

	const finish = (key: number) => {
		const c = collecting.get(key);
		if (!c) return;
		collecting.delete(key);
		clearTimeout(c.timer);
		send(botProcesses.get(c.from), {
			type: "stats-result",
			id: c.id,
			counts: [...c.replies.entries()]
				.sort(([a], [b]) => a - b)
				.map(([, counts]) => counts),
		});
	};

	const onMessage = (index: number, msg: BotToLauncher) => {
		if (msg?.type === "stats-request") {
			const key = nextCollection++;
			collecting.set(key, {
				from: index,
				id: msg.id,
				replies: new Map(),
				timer: setTimeout(() => finish(key), COLLECT_TIMEOUT_MS),
			});
			for (const child of botProcesses.values())
				send(child, { type: "stats-collect", id: key });
		} else if (msg?.type === "stats-reply") {
			const c = collecting.get(msg.id);
			if (!c) return;
			c.replies.set(index, msg.counts);
			if (c.replies.size >= botProcesses.size) finish(msg.id);
		}
	};
	return {
		listen(index, child) {
			child.on("message", (msg: BotToLauncher) => onMessage(index, msg));
		},
	};
}
