// Retention for the command framework's persistent components (`elements`,
// src/bot/framework/elements.ts: game boards and other buttons) and the rows left in the
// old `games` table (nothing writes it; its rows were copied to `elements`, and age out
// here). Both count as "games" in the retention metric. They aren't tied to a
// server, so nothing else ever deletes them: a row nobody has touched for 90 days is
// deleted. `last_used` is set on create and on every button press; a button on a purged
// game answers that its buttons stopped working (elements.ts goneText).
import { globalKnex } from "../db/knex";
import { log } from "../observability/log";
import { retentionDeleted } from "../observability/metrics";

const GAME_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const PURGE_BATCH_SIZE = 5000;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** An element row about to be deleted: its kind and its state (JSON text). */
export type PurgedElement = { kind: string; state: string };
let onElementsPurged: (rows: PurgedElement[]) => void = () => {};
/** Tells `fn` which element rows the purge deletes (the games count the unfinished). */
export function whenElementsPurged(fn: (rows: PurgedElement[]) => void): void {
	onElementsPurged = fn;
}

async function purgeOld(
	table: "games" | "elements",
	now = Date.now(),
): Promise<number> {
	const cutoff = now - GAME_RETENTION_MS;
	let total = 0;
	for (;;) {
		// ordered, so the select for the hook and the delete pick the same rows
		const batch = globalKnex!(table)
			.select("id")
			.where("last_used", "<", cutoff)
			.orderBy("id")
			.limit(PURGE_BATCH_SIZE);
		if (table === "elements")
			onElementsPurged(
				await globalKnex!(table)
					.whereIn("id", batch.clone())
					.select("kind", "state"),
			);
		const deleted: number = await globalKnex!(table)
			.whereIn("id", batch)
			.del();
		total += deleted;
		retentionDeleted("games", deleted);
		if (deleted < PURGE_BATCH_SIZE) return total;
		await new Promise((r) => setTimeout(r, 100)); // let other queries in between batches
	}
}

let purgeTimer: NodeJS.Timeout | undefined;
/** Purge now, then daily. The tables are shared by all bot processes: call this in one. */
export function startGameRetention(): void {
	if (purgeTimer) return;
	const purge = () => {
		for (const table of ["games", "elements"] as const)
			purgeOld(table)
				.then((n) => {
					if (n > 0)
						log.info(
							`[${table}] purged ${n} ${table} unused for 90 days`,
						);
				})
				.catch((e: unknown) =>
					log.error(`[${table}] failed to purge old ${table}`, {
						err: e,
					}),
				);
	};
	purge();
	purgeTimer = setInterval(purge, PURGE_INTERVAL_MS);
	purgeTimer.unref?.();
}
