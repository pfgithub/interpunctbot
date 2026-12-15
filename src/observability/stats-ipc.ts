// ip!stats across the bot processes: each answers the launcher (src/launcher.ts) with its
// counts, and the one that runs the command asks the launcher for everyone's.

import { log } from "./log";

/** What one bot process reports for ip!stats. */
export type ProcessCounts = { ids: number[]; guilds: number; users: number };

// The launcher (src/launcher.ts) collects these over its IPC channel:
//   bot → launcher  {t: "stats-request", id}
//   launcher → every bot  {t: "stats-collect", id};  bot → launcher  {t: "stats-reply", id, data}
//   launcher → asking bot  {t: "stats-result", id, data: ProcessCounts[]}
let localStats: (() => ProcessCounts) | undefined;
let nextRequest = 0;
const pending = new Map<number, (data: ProcessCounts[]) => void>();

/** Answers the launcher's stats requests with this process's numbers (call once). */
export function answerStatsRequests(stats: () => ProcessCounts): void {
	localStats = stats;
	if (!process.send) return;
	process.on(
		"message",
		(msg: { t?: string; id?: number; data?: ProcessCounts[] }) => {
			if (msg?.t === "stats-collect") {
				process.send?.({
					t: "stats-reply",
					id: msg.id,
					data: stats(),
				});
			} else if (
				msg?.t === "stats-result" &&
				typeof msg.id === "number"
			) {
				pending.get(msg.id)?.(msg.data ?? []);
				pending.delete(msg.id);
			}
		},
	);
}

/** Every bot process's stats (this one only if there's no way to ask the others); after answerStatsRequests. */
export async function allProcessCounts(): Promise<ProcessCounts[]> {
	const stats = localStats;
	if (!stats) throw new Error("answerStatsRequests wasn't called");
	if (!process.send) return [stats()];
	const id = nextRequest++;
	return await new Promise<ProcessCounts[]>((resolve) => {
		const timer = setTimeout(() => {
			pending.delete(id);
			resolve([stats()]);
		}, 5000);
		pending.set(id, (data) => {
			clearTimeout(timer);
			resolve(data);
		});
		process.send!({ t: "stats-request", id });
	});
}

/** The number of servers across every bot process; -1 if it can't be counted. */
export async function totalGuildCount(): Promise<number> {
	try {
		return (await allProcessCounts()).reduce((t, s) => t + s.guilds, 0);
	} catch (e) {
		log.warn("could not collect the processes' counts", { err: e });
		return -1;
	}
}
