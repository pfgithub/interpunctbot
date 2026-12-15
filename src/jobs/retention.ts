// Retention for the command framework's persistent components (`elements`,
// src/bot/framework/elements.ts: game boards and other buttons), counted as "elements" in
// the retention metric. They aren't tied to a server, so nothing else ever deletes them: a row nobody has touched for 90 days is
// deleted. `last_used` is set on create and on every button press; a button on a purged
// game answers that its buttons stopped working (elements.ts goneText).
import { deleteInBatches } from "../db/batch-delete";
import { db } from "../db/knex";
import { log } from "../observability/log";
import { retentionDeleted } from "../observability/metrics";

const GAME_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** An element row about to be deleted: its kind and its state (JSON text). */
type PurgedElement = { kind: string; state: string };

/** `onPurged` is told which rows each batch deletes, before it does. */
async function purgeOld(
	onPurged: (rows: PurgedElement[]) => void,
	now = Date.now(),
): Promise<number> {
	const cutoff = now - GAME_RETENTION_MS;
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

let purgeTimer: NodeJS.Timeout | undefined;
/**
 * Purge now, then daily. The tables are shared by all bot processes: call this in one.
 * `onPurged` is told which element rows the purge deletes (the games count the unfinished).
 */
export function startGameRetention(
	onPurged: (rows: PurgedElement[]) => void,
): void {
	if (purgeTimer) return;
	const purge = () => {
		purgeOld(onPurged)
			.then((n) => {
				if (n > 0)
					log.info(
						`[elements] purged ${n} elements unused for 90 days`,
					);
			})
			.catch((e: unknown) =>
				log.error("[elements] failed to purge old elements", {
					err: e,
				}),
			);
	};
	purge();
	purgeTimer = setInterval(purge, PURGE_INTERVAL_MS);
	purgeTimer.unref?.();
}
