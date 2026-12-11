// Deleting a server's data after the bot is removed from it (privacy policy, /privacy).
//
// Not right away: a GUILD_DELETE can be wrong (or followed by a quick re-invite). So a
// removal is recorded in `guild_deletions`, and after GUILD_DELETE_DELAY_MS
// the bot asks Discord's REST API whether it really isn't in the server, and only then
// deletes the data (Database.deleteAllData). A rejoin (GUILD_CREATE) cancels it, also while
// that check is running: the data is deleted in one transaction with the pending row, and
// only if the row is still the one the check claimed.
//
// A removal the database couldn't record (an outage) is retried until it is recorded or the
// bot rejoins: until then nothing would delete the data. The retry is in memory, so it is
// lost if the process stops before the database is back. Nor is a removal while the bot is
// down recorded: Discord sends no GUILD_DELETE for it, the server is just missing from READY
// (a known bug, pinned in tests/scenarios/data-deletion.test.ts).
//
// The pending deletions are in the database, so they survive a restart: on startup the
// first bot process (startGuildDeletionSweep) processes those that are due, and checks
// hourly.
// Transport-agnostic: the caller passes how to ask Discord (`GuildDeletionDeps`).
import { globalKnex } from "./db";
import Database from "./Database";
import { log } from "./log";
import { guildDataDeletion, retentionDeleted } from "./metrics";

const GUILD_DELETE_DELAY_MS = 10 * 60 * 1000;
/** After a failed check (Discord or the database unreachable), try again this much later. */
const RETRY_MS = 60 * 60 * 1000;
/** After a failed insert of a removal, try again this much later, doubling up to RETRY_MS. */
const SCHEDULE_RETRY_MS = 60 * 1000;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

export type GuildDeletionDeps = {
	/** The guild is in this process's cache (the bot is in it). */
	inCache: (guildId: string) => boolean;
	/**
	 * Ask Discord, bypassing the cache: true if the bot is in the guild, false if Discord says
	 * it isn't (403 Missing Access / 404 Unknown Guild). Throws on anything else (outage).
	 */
	isBotInGuild: (guildId: string) => Promise<boolean>;
};

type Row = { guild_id: string; delete_after: string | number };
const table = () => globalKnex!<Row>("guild_deletions");
/** Per guild: its delayed check, or the retry of a removal not recorded yet. */
const timers = new Map<string, NodeJS.Timeout>();

function setGuildTimer(guildId: string, ms: number, fn: () => void): void {
	clearTimeout(timers.get(guildId));
	const timer = setTimeout(() => {
		timers.delete(guildId);
		fn();
	}, ms);
	timer.unref?.();
	timers.set(guildId, timer);
}

function arm(
	deps: GuildDeletionDeps,
	guildId: string,
	deleteAfter: number,
	ms: number,
): void {
	setGuildTimer(guildId, ms, () => {
		processGuildDeletion(deps, guildId, deleteAfter).catch((e: unknown) =>
			log.error("[guild] deletion check failed", {
				guild: guildId,
				err: e,
			}),
		);
	});
}

/**
 * Schedules and cancels for one guild run one after another, in the order its events came
 * (one shard, in order): a rejoin right after a removal must find the row the removal is
 * still inserting, but the two queries would otherwise run on separate pool connections.
 */
const queues = new Map<string, Promise<void>>();
function inOrder(guildId: string, fn: () => Promise<void>): Promise<void> {
	const run = (queues.get(guildId) ?? Promise.resolve())
		.catch(() => {}) // the previous caller handles its own failure
		.then(fn);
	queues.set(guildId, run);
	const done = () => {
		if (queues.get(guildId) === run) queues.delete(guildId);
	};
	run.then(done, done);
	return run;
}

/** The bot was removed from a guild (GUILD_DELETE without `unavailable`). */
export function scheduleGuildDeletion(
	deps: GuildDeletionDeps,
	guildId: string,
	retryMs = SCHEDULE_RETRY_MS,
): Promise<void> {
	return inOrder(guildId, async () => {
		const deleteAfter = Date.now() + GUILD_DELETE_DELAY_MS;
		try {
			await table()
				.insert({ guild_id: guildId, delete_after: deleteAfter })
				.onConflict("guild_id")
				.merge();
		} catch (e) {
			log.error("[guild] could not schedule data deletion, retrying", {
				guild: guildId,
				retry_s: retryMs / 1000,
				err: e,
			});
			// a rejoin (cancelGuildDeletion) or a newer removal clears this timer
			setGuildTimer(guildId, retryMs, () => {
				scheduleGuildDeletion(
					deps,
					guildId,
					Math.min(retryMs * 2, RETRY_MS),
				).catch((e2: unknown) =>
					log.error("[guild] could not schedule data deletion", {
						guild: guildId,
						err: e2,
					}),
				);
			});
			return;
		}
		arm(deps, guildId, deleteAfter, GUILD_DELETE_DELAY_MS);
		log.info("[guild] left, data deletion scheduled", { guild: guildId });
	});
}

/**
 * The bot joined a guild (a GUILD_CREATE after startup, not the initial ones for every
 * guild): a pending deletion for it is canceled.
 */
export function cancelGuildDeletion(guildId: string): Promise<void> {
	// now and in turn: a retry of the removal must not fire while this waits in the queue,
	// and a removal ahead of it in the queue arms a new timer
	clearTimeout(timers.get(guildId));
	timers.delete(guildId);
	return inOrder(guildId, async () => {
		clearTimeout(timers.get(guildId));
		timers.delete(guildId);
		const n = await table().where({ guild_id: guildId }).del();
		if (n > 0)
			log.info("[guild] rejoined, data deletion canceled", {
				guild: guildId,
			});
	});
}

/**
 * Claim the pending deletion (compare-and-set on the `delete_after` the caller saw, so two
 * processes or a newer GUILD_DELETE don't process it twice), check with Discord, then delete.
 */
async function processGuildDeletion(
	deps: GuildDeletionDeps,
	guildId: string,
	expected: number,
): Promise<void> {
	const retryAt = Date.now() + RETRY_MS;
	const claimed = await table()
		.where({ guild_id: guildId, delete_after: expected })
		.update({ delete_after: retryAt });
	if (claimed === 0) return; // canceled, rescheduled, or another process has it

	let present: boolean;
	try {
		present = deps.inCache(guildId) || (await deps.isBotInGuild(guildId));
	} catch (e) {
		// can't tell (Discord outage): keep the row, try again later
		log.warn("[guild] could not check membership, retrying later", {
			guild: guildId,
			err: e,
		});
		guildDataDeletion("retry");
		arm(deps, guildId, retryAt, RETRY_MS);
		return;
	}
	if (present) {
		guildDataDeletion("still_member");
		await table().where({ guild_id: guildId, delete_after: retryAt }).del();
		log.info("[guild] still a member, data deletion canceled", {
			guild: guildId,
		});
		return;
	}
	// The answer may be stale by now: a rejoin while Discord was asked deletes the row
	// (cancelGuildDeletion), a newer removal changes it. So the data goes only together with
	// the row this check claimed, in one transaction; a cancel waits for it or wins.
	const deleted = await new Database(guildId).deleteAllData(
		async (trx) =>
			(await trx<Row>("guild_deletions")
				.where({ guild_id: guildId, delete_after: retryAt })
				.del()) > 0,
	);
	if (!deleted) {
		log.info(
			"[guild] canceled or rescheduled during the check, data kept",
			{
				guild: guildId,
			},
		);
		return;
	}
	guildDataDeletion("deleted");
	retentionDeleted("guild_data", 1);
	log.info("[guild] deleted data", { guild: guildId });
}

/**
 * Process the pending deletions that are due, one at a time; with `armFuture`, also set
 * timers for the ones that aren't due yet (at startup, for removals just before a restart).
 */
async function sweepGuildDeletions(
	deps: GuildDeletionDeps,
	opts: { armFuture?: boolean } = {},
): Promise<void> {
	const now = Date.now();
	const rows = await table().orderBy("delete_after").select("*");
	for (const row of rows) {
		const at = Number(row.delete_after);
		if (at <= now) await processGuildDeletion(deps, row.guild_id, at);
		else if (opts.armFuture && !timers.has(row.guild_id))
			arm(deps, row.guild_id, at, at - now);
	}
}

let sweepTimer: NodeJS.Timeout | undefined;
/** Pending deletions from before a restart: now, then hourly. Call this in one bot process. */
export function startGuildDeletionSweep(deps: GuildDeletionDeps): void {
	if (sweepTimer) return;
	const sweep = (armFuture: boolean) => {
		sweepGuildDeletions(deps, { armFuture }).catch((e: unknown) =>
			log.error("[guild] pending deletion sweep failed", { err: e }),
		);
	};
	sweep(true);
	sweepTimer = setInterval(() => sweep(false), SWEEP_INTERVAL_MS);
	sweepTimer.unref?.();
}
