// Retention for the command framework's persistent components (`elements`,
// src/bot/framework/elements.ts: game boards and other buttons). They aren't tied to a
// server, so nothing else deletes them: a row nobody has touched for 90 days is deleted.
// `last_used` is set on create and on every button press; a button on a deleted element
// answers that its buttons stopped working (elements.ts goneText). The retention metric
// counts them as "games" (a Prometheus label dashboards use).

import { deleteInBatches } from "../db/batch-delete";
import { db } from "../db/connection";
import { logger } from "../observability/log";
import { retentionDeleted } from "../observability/metrics";
import { testEvent } from "../observability/test-events";

const log = logger("elements");

const UNUSED_FOR_MS = 90 * 24 * 60 * 60 * 1000;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** An element row about to be deleted: its kind and its state (JSON text). */
type PurgedElement = { kind: string; state: string };
/** Told which rows each purge deletes (the games count the unfinished ones). */
type OnPurged = (rows: PurgedElement[]) => void;

async function purgeUnusedElements(onPurged: OnPurged): Promise<number> {
	const cutoff = Date.now() - UNUSED_FOR_MS;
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
	retentionDeleted("games", deleted);
	return deleted;
}

let purgeTimer: NodeJS.Timeout | undefined;
/** Purge now, then daily. The tables are shared by all bot processes: call this in one. */
export function startElementRetention(onPurged: OnPurged): void {
	if (purgeTimer) return;
	const purge = () => {
		purgeUnusedElements(onPurged)
			.then((n) => {
				if (n > 0)
					log.info("deleted unused elements", {
						elements: n,
						unused_days: 90,
					});
				testEvent({ event: "elementsPurged", count: n });
			})
			.catch((e: unknown) =>
				log.error("deleting unused elements failed", {
					err: e,
				}),
			);
	};
	purge();
	purgeTimer = setInterval(purge, PURGE_INTERVAL_MS);
	purgeTimer.unref?.();
}
