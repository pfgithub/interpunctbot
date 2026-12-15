// Retention for rows that aren't tied to a server, so nothing else deletes them. The tables
// are shared by all bot processes: each job runs in one (src/bot/app.ts).
//
// - The command framework's persistent components (`elements`,
//   src/bot/framework/elements.ts: game boards and other buttons): a row nobody has touched
//   for 90 days is deleted. `last_used` is set on create and on every button press; a
//   button on a deleted element answers that its buttons stopped working (elements.ts
//   goneText). The retention metric counts them as "elements".
// - The usage counters (`usage_daily`, src/observability/command-usage.ts): rows older
//   than 400 days.

import { deleteInBatches } from "../db/batch-delete";
import { db } from "../db/connection";
import { utcDate, utcDay } from "../lib/utc-day";
import { logger } from "../observability/log";
import { retentionDeleted } from "../observability/metrics";
import { testEvent } from "../observability/test-events";

const log = logger("elements");
const usageLog = logger("usage");

const DAY_MS = 24 * 60 * 60 * 1000;
const UNUSED_FOR_DAYS = 90;
const PURGE_INTERVAL_MS = DAY_MS;
// a bit over a year, so a month can still be compared with the same month a year earlier
const USAGE_KEPT_DAYS = 400;

/** An element row about to be deleted: its kind and its state (JSON text). */
type PurgedElement = { kind: string; state: string };
/** Told which rows each purge deletes (the games count the unfinished ones). */
type OnPurged = (rows: PurgedElement[]) => void;

async function purgeUnusedElements(onPurged: OnPurged): Promise<number> {
	const cutoff = Date.now() - UNUSED_FOR_DAYS * DAY_MS;
	const deleted = await deleteInBatches(
		"elements",
		(q) => q.where("last_used", "<", cutoff),
		{
			before: async (ids) =>
				onPurged(
					await db()("elements")
						.whereIn("id", ids)
						.select("kind", "state"),
				),
		},
	);
	retentionDeleted("elements", deleted);
	return deleted;
}

async function purgeOldUsage(): Promise<number> {
	const today = utcDay(Date.now());
	// whole days at a time (the key is day, process, metric and key)
	const deleted = await deleteInBatches(
		"usage_daily",
		(q) => q.where("day", "<", utcDate(today - USAGE_KEPT_DAYS)),
		{ key: "day" },
	);
	retentionDeleted("usage_daily", deleted);
	return deleted;
}

/** The retention jobs of one bot process. */
export type Retention = {
	/**
	 * Purge now, then daily; a second call does nothing. The tables are shared by all bot
	 * processes: start it in one.
	 */
	start: () => void;
};

/** The jobs; `onPurged` is told which element rows each purge deletes. */
export function createRetention(onPurged: OnPurged): Retention {
	let purgeTimer: NodeJS.Timeout | undefined;
	const purgeElements = () =>
		purgeUnusedElements(onPurged)
			.then((n) => {
				if (n > 0)
					log.info("deleted unused elements", {
						elements: n,
						unused_days: UNUSED_FOR_DAYS,
					});
				testEvent({ event: "elementsPurged", count: n });
			})
			.catch((e: unknown) =>
				log.error("deleting unused elements failed", { err: e }),
			);
	const purgeUsage = () =>
		purgeOldUsage()
			.then((n) => {
				if (n > 0)
					usageLog.info("deleted old rows", {
						rows: n,
						older_than_days: USAGE_KEPT_DAYS,
					});
			})
			.catch((e: unknown) =>
				usageLog.error("deleting old rows failed", { err: e }),
			);
	const purge = () => {
		void purgeElements();
		void purgeUsage();
	};
	return {
		start() {
			if (purgeTimer) return;
			purge();
			purgeTimer = setInterval(purge, PURGE_INTERVAL_MS);
			purgeTimer.unref?.();
		},
	};
}
