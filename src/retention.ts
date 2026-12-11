// Retention for game boards (the `games` table, button games). Games aren't tied to a
// server, so nothing else ever deletes them: a game nobody has touched for 90 days is
// deleted. `last_used` is set on create and on every button press (tictactoe.ts); a
// button on a purged game answers "This game no longer exists."
import { globalKnex } from "./db";
import { log } from "./log";
import { retentionDeleted } from "./metrics";

const GAME_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const PURGE_BATCH_SIZE = 5000;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;

async function purgeOldGames(now = Date.now()): Promise<number> {
	const cutoff = now - GAME_RETENTION_MS;
	let total = 0;
	for (;;) {
		const deleted: number = await globalKnex!("games")
			.whereIn(
				"id",
				globalKnex!("games")
					.select("id")
					.where("last_used", "<", cutoff)
					.limit(PURGE_BATCH_SIZE),
			)
			.del();
		total += deleted;
		retentionDeleted("games", deleted);
		if (deleted < PURGE_BATCH_SIZE) return total;
		await new Promise((r) => setTimeout(r, 100)); // let other queries in between batches
	}
}

let purgeTimer: NodeJS.Timeout | undefined;
/** Purge now, then daily. The table is shared by all shards: call this on one of them. */
export function startGameRetention(): void {
	if (purgeTimer) return;
	const purge = () => {
		purgeOldGames()
			.then((n) => {
				if (n > 0)
					log.info(`[games] purged ${n} games unused for 90 days`);
			})
			.catch((e) =>
				log.error("[games] failed to purge old games", { err: e }),
			);
	};
	purge();
	purgeTimer = setInterval(purge, PURGE_INTERVAL_MS);
	purgeTimer.unref?.();
}
