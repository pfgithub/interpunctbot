// Retention for rows that aren't tied to a server, so nothing else deletes them. The tables
// are shared by all bot processes: one process runs these (src/bot/app.ts).
//
// - The command framework's persistent components (`elements`,
//   src/bot/framework/elements.ts: game boards and other buttons): a row nobody has touched
//   for 90 days is deleted. `last_used` is set on create and on every button press; a
//   button on a deleted element answers that its buttons stopped working (elements.ts
//   goneText). The retention metric counts them as "elements".
// - Error reports (`error_reports`, src/observability/report-error.ts): reports not seen
//   for 30 days.
// - The usage counters (`usage_daily`, src/observability/command-usage.ts): rows older
//   than 400 days.

import { deleteInBatches } from "../db/batch-delete";
import { db } from "../db/connection";
import { DAY_MS, utcDate, utcDay } from "../lib/utc-day";
import { logger } from "../observability/log";
import { retentionDeleted } from "../observability/bot-metrics";
import { testEvent } from "../observability/test-events";

const HOUR_MS = 60 * 60 * 1000;
const ELEMENTS_UNUSED_DAYS = 90;
const ERROR_REPORTS_UNSEEN_DAYS = 30;
// a bit over a year, so a month can still be compared with the same month a year earlier
const USAGE_KEPT_DAYS = 400;

/** An element row about to be deleted: its kind and its state (JSON text). */
type PurgedElement = { kind: string; state: string };
/** Told which rows each purge deletes (the games count the unfinished ones). */
type OnPurged = (rows: PurgedElement[]) => void;

/**
 * Purge now, then on each table's interval, until `stop`. `onElementsPurged` is told the
 * element rows before they're deleted.
 */
export function startRetention(onElementsPurged: OnPurged): { stop(): void } {
	const timers = [
		every(DAY_MS, () => purgeUnusedElements(onElementsPurged)),
		every(6 * HOUR_MS, purgeOldErrorReports),
		every(DAY_MS, purgeOldUsage),
	];
	return {
		stop: () => timers.forEach((t) => clearInterval(t)),
	};
}

/** Runs `purge` now and every `intervalMs`; its failures are logged by the purge. */
function every(intervalMs: number, purge: () => Promise<void>): NodeJS.Timeout {
	void purge();
	const timer = setInterval(() => void purge(), intervalMs);
	timer.unref();
	return timer;
}

const elementsLog = logger("elements");

async function purgeUnusedElements(onPurged: OnPurged): Promise<void> {
	try {
		const cutoff = Date.now() - ELEMENTS_UNUSED_DAYS * DAY_MS;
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
		if (deleted > 0)
			elementsLog.info("deleted unused elements", {
				elements: deleted,
				unused_days: ELEMENTS_UNUSED_DAYS,
			});
		testEvent({ event: "elementsPurged", count: deleted });
	} catch (e) {
		elementsLog.error("deleting unused elements failed", { err: e });
	}
}

const errorReportsLog = logger("error reports");

async function purgeOldErrorReports(): Promise<void> {
	try {
		const cutoff = Date.now() - ERROR_REPORTS_UNSEEN_DAYS * DAY_MS;
		const deleted = await deleteInBatches("error_reports", (q) =>
			q.where("last_seen", "<", cutoff),
		);
		retentionDeleted("error_reports", deleted);
		if (deleted > 0)
			errorReportsLog.info("deleted old reports", { reports: deleted });
		testEvent({ event: "errorReportsPurged", count: deleted });
	} catch (e) {
		errorReportsLog.error("deleting old reports failed", { err: e });
	}
}

const usageLog = logger("usage");

async function purgeOldUsage(): Promise<void> {
	try {
		const today = utcDay(Date.now());
		// one statement: a day expires each day, a few hundred rows (a key per command)
		const deleted = await db()("usage_daily")
			.where("day", "<", utcDate(today - USAGE_KEPT_DAYS))
			.delete();
		retentionDeleted("usage_daily", deleted);
		if (deleted > 0)
			usageLog.info("deleted old rows", {
				rows: deleted,
				older_than_days: USAGE_KEPT_DAYS,
			});
		testEvent({ event: "usagePurged", count: deleted });
	} catch (e) {
		usageLog.error("deleting old rows failed", { err: e });
	}
}
