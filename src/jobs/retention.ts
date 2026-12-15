// Retention for the command framework's persistent components (`elements`,
// src/bot/framework/elements.ts: game boards and other buttons), counted as "games" in the
// retention metric. They aren't tied to a server, so nothing else ever deletes them: a row nobody has touched for 90 days is
// deleted. `last_used` is set on create and on every button press; a button on a purged
// game answers that its buttons stopped working (elements.ts goneText).
import { deleteInBatches } from "../db/batch-delete";
import { db } from "../db/knex";
import { logger } from "../observability/log";
import { retentionDeleted } from "../observability/metrics";

const log = logger("elements");

const GAME_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** An element row about to be deleted: its kind and its state (JSON text). */
export type PurgedElement = { kind: string; state: string };
let onElementsPurged: (rows: PurgedElement[]) => void = () => {};
/** Tells `fn` which element rows the purge deletes (the games count the unfinished). */
export function whenElementsPurged(fn: (rows: PurgedElement[]) => void): void {
	onElementsPurged = fn;
}

async function purgeOld(now = Date.now()): Promise<number> {
	const cutoff = now - GAME_RETENTION_MS;
	const deleted = await deleteInBatches(
		"elements",
		(q) => q.where("last_used", "<", cutoff),
		{
			before: async (ids) =>
				onElementsPurged(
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
export function startGameRetention(): void {
	if (purgeTimer) return;
	const purge = () => {
		purgeOld()
			.then((n) => {
				if (n > 0)
					log.info("deleted unused elements", {
						elements: n,
						unused_days: 90,
					});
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
