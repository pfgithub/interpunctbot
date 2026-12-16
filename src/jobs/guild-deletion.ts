// Deleting a server's data after the bot is removed from it (privacy policy, /privacy).
//
// Not right away: a GUILD_DELETE can be wrong (or followed by a quick re-invite). So a
// removal is recorded in `guild_deletions`, and after GUILD_DELETE_DELAY_MS
// the bot asks Discord's REST API whether it really isn't in the server, and only then
// deletes the data (deleteGuildData). A rejoin (GUILD_CREATE) cancels it, also while
// that check is running: the data is deleted in one transaction with the pending row, and
// only if the row is still the one the check claimed.
//
// A removal is a GUILD_DELETE, or a guild missing from a shard's fresh READY
// (src/transport/guilds.ts). A removal while the bot process was down has neither: on
// startup, each bot process reconciles its shards (reconcileGuildDeletions): a server with
// stored data on one of its shards that READY didn't list gets a pending deletion too.
//
// A removal the database couldn't record (an outage) is retried until it is recorded or the
// bot rejoins: until then nothing would delete the data. The retry is in memory; if the
// process stops first, the next startup's reconciliation records it.
//
// The pending deletions are in the database, so they survive a restart: on startup the
// first bot process (GuildDeletions.startSweep) processes those that are due, and checks
// hourly, one server a second (Discord bans an IP that makes 10,000 failed requests in
// 10 minutes, and each check of a server the bot left is a 403).
// Transport-agnostic: the caller passes how to ask Discord (`GuildDeletionDeps`).
import type { Knex } from "knex";
import { db } from "../db/connection";
import { tableList, type RowOf } from "../db/tables";
import GuildRow from "../db/guild-row";
import { isSnowflake, shardOfGuild } from "../lib/snowflake";
import { logger } from "../observability/log";
import {
	guildDataDeletion,
	guildReconciled,
	retentionDeleted,
} from "../observability/bot-metrics";
import { sleep } from "../lib/sleep";
import { testEvent } from "../observability/test-events";
import { HOUR, MINUTE, SECOND } from "../lib/time-units";

const log = logger("guilds");

const GUILD_DELETE_DELAY_MS = 10 * MINUTE;
/** After a failed check (Discord or the database unreachable), try again this much later. */
const RETRY_MS = HOUR;
/** After a failed insert of a removal, try again this much later, doubling up to RETRY_MS. */
const SCHEDULE_RETRY_MS = MINUTE;
const SWEEP_INTERVAL_MS = HOUR;
/** The sweep's pause between two due deletions: at most one membership check a second. */
const SWEEP_GAP_MS = SECOND;
/**
 * The startup sweep sets a timer for at most this many deletions that aren't due yet; the
 * hourly sweep (paced) takes the rest. A timer fires its check at once, unpaced.
 */
const ARM_MAX = 100;
/** Reconciliation: stored server ids read per query, and the pause after each query. */
const RECONCILE_PAGE = 500;
const RECONCILE_PAUSE_MS = SECOND;

export type GuildDeletionDeps = {
	/** The guild is in this process's cache (the bot is in it). */
	inCache: (guildId: string) => boolean;
	/**
	 * Ask Discord, bypassing the cache: true if the bot is in the guild, false if Discord says
	 * it isn't (403 Missing Access / 404 Unknown Guild). Throws on anything else (outage).
	 */
	isBotInGuild: (guildId: string) => Promise<boolean>;
};

/** A recorded removal: the data is deleted after `delete_after` (ms), once Discord confirms. */
type PendingDeletion = RowOf<"guild_deletions">;
const pendingDeletions = () => db()<PendingDeletion>("guild_deletions");

/** Deleting the data of servers the bot was removed from, for one bot process. */
export type GuildDeletions = {
	/** The bot was removed from a guild (GUILD_DELETE without `unavailable`). */
	schedule: (guildId: string) => Promise<void>;
	/**
	 * The bot joined a guild (a GUILD_CREATE after startup, not the initial ones for every
	 * guild): a pending deletion for it is canceled.
	 */
	cancel: (guildId: string) => Promise<void>;
	/** Pending deletions from before a restart: now, then hourly. Call this in one bot process. */
	startSweep: () => void;
	/**
	 * Runs the startup reconciliation once per shard, after that shard's first READY
	 * (`shardReady`): a shard whose READY never comes is never reconciled. Shards that are
	 * ready while a run is going are reconciled together in the next run.
	 */
	reconciler: (opts: ReconcileOptions) => (shardId: number) => void;
};

/** The bot process's guild deletions: their timers, per-guild queues and hourly sweep. */
export function createGuildDeletions(deps: GuildDeletionDeps): GuildDeletions {
	/** Per guild: its delayed check, or the retry of a removal not recorded yet. */
	const timers = new Map<string, NodeJS.Timeout>();
	/**
	 * Schedules and cancels for one guild run one after another, in the order its events
	 * came (one shard, in order): a rejoin right after a removal must find the row the
	 * removal is still inserting, but the two queries would otherwise run on separate pool
	 * connections.
	 */
	const queues = new Map<string, Promise<void>>();
	let sweepTimer: NodeJS.Timeout | undefined;

	function setGuildTimer(guildId: string, ms: number, fn: () => void): void {
		clearTimeout(timers.get(guildId));
		const timer = setTimeout(() => {
			timers.delete(guildId);
			fn();
		}, ms);
		timer.unref?.();
		timers.set(guildId, timer);
	}

	function arm(guildId: string, deleteAfter: number, ms: number): void {
		setGuildTimer(
			guildId,
			ms,
			() => void checkAndDelete(deps, guildId, deleteAfter, arm),
		);
	}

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

	function schedule(
		guildId: string,
		retryMs = SCHEDULE_RETRY_MS,
	): Promise<void> {
		return inOrder(guildId, async () => {
			const deleteAfter = Date.now() + GUILD_DELETE_DELAY_MS;
			try {
				await pendingDeletions()
					.insert({ guild_id: guildId, delete_after: deleteAfter })
					.onConflict("guild_id")
					.merge();
			} catch (e) {
				log.error("scheduling the data deletion failed, retrying", {
					guild: guildId,
					retry_s: retryMs / 1000,
					err: e,
				});
				testEvent({ event: "guildDataScheduleFailed", guild: guildId });
				// a rejoin (cancel) or a newer removal clears this timer
				setGuildTimer(guildId, retryMs, () => {
					schedule(guildId, Math.min(retryMs * 2, RETRY_MS)).catch(
						(e2: unknown) =>
							log.error("scheduling the data deletion failed", {
								guild: guildId,
								err: e2,
							}),
					);
				});
				return;
			}
			arm(guildId, deleteAfter, GUILD_DELETE_DELAY_MS);
			log.info("left, data deletion scheduled", { guild: guildId });
			testEvent({
				event: "guildDataScheduled",
				guild: guildId,
				why: "left",
			});
		});
	}

	function cancel(guildId: string): Promise<void> {
		// now and in turn: a retry of the removal must not fire while this waits in the
		// queue, and a removal ahead of it in the queue arms a new timer
		clearTimeout(timers.get(guildId));
		timers.delete(guildId);
		return inOrder(guildId, async () => {
			clearTimeout(timers.get(guildId));
			timers.delete(guildId);
			const n = await pendingDeletions()
				.where({ guild_id: guildId })
				.del();
			if (n > 0) {
				log.info("rejoined, data deletion canceled", {
					guild: guildId,
				});
				testEvent({
					event: "guildDataKept",
					guild: guildId,
					why: "rejoined",
				});
			}
		});
	}

	/**
	 * Process the pending deletions that are due, one at a time, SWEEP_GAP_MS apart; with
	 * `armFuture`, also set timers for (up to ARM_MAX of) the ones that aren't due yet (at
	 * startup, for removals just before a restart).
	 */
	async function sweepGuildDeletions(armFuture: boolean): Promise<void> {
		const now = Date.now();
		const rows = await pendingDeletions()
			.orderBy("delete_after")
			.select("*");
		let armed = 0;
		let due = 0;
		for (const row of rows) {
			const at = Number(row.delete_after);
			if (at <= now) {
				if (due) await sleep(SWEEP_GAP_MS, { unref: true });
				due++;
				// a failure is logged: the others are still due
				await checkAndDelete(deps, row.guild_id, at, arm);
			} else if (
				armFuture &&
				armed < ARM_MAX &&
				!timers.has(row.guild_id)
			) {
				armed++;
				arm(row.guild_id, at, at - now);
			}
		}
		testEvent({ event: "guildDeletionsSwept", due, armed });
	}

	function startSweep(): void {
		if (sweepTimer) return;
		// a sweep can take longer than the interval (one check a second): don't start a second
		let sweeping = false;
		const sweep = (armFuture: boolean) => {
			if (sweeping) return;
			sweeping = true;
			sweepGuildDeletions(armFuture)
				.catch((e: unknown) =>
					log.error("sweeping pending deletions failed", { err: e }),
				)
				.finally(() => (sweeping = false));
		};
		sweep(true);
		sweepTimer = setInterval(() => sweep(false), SWEEP_INTERVAL_MS);
		sweepTimer.unref?.();
	}

	const reconcileDeps: ReconcileDeps = {
		present: deps.inCache,
		cancel,
		armIfIdle: (guildId, at) => {
			if (!timers.has(guildId))
				arm(guildId, at, Math.max(0, at - Date.now()));
		},
	};

	return {
		schedule: (guildId) => schedule(guildId),
		cancel,
		startSweep,
		reconciler: (opts) => guildReconciler(opts, reconcileDeps),
	};
}

/**
 * processGuildDeletion for one guild, its failure logged (its row stays claimed, so a later
 * sweep retries it); `arm` sets the guild's retry timer.
 */
async function checkAndDelete(
	deps: GuildDeletionDeps,
	guildId: string,
	deleteAfter: number,
	arm: (guildId: string, deleteAfter: number, ms: number) => void,
): Promise<void> {
	try {
		await processGuildDeletion(deps, guildId, deleteAfter, (at, ms) =>
			arm(guildId, at, ms),
		);
	} catch (e) {
		log.error("deletion check failed", { guild: guildId, err: e });
	}
}

/**
 * Claim the pending deletion (compare-and-set on the `delete_after` the caller saw, so two
 * processes or a newer GUILD_DELETE don't process it twice), check with Discord, then
 * delete. `retry` arms the next check when Discord can't be asked.
 */
/**
 * The bot was removed from the guild: delete everything stored for it, every table's rows
 * for the server (see the privacy policy). `onlyIf` runs first in the same transaction; if
 * it returns false nothing is deleted and this returns false.
 */
export async function deleteGuildData(
	guildId: string,
	onlyIf?: (trx: Knex.Transaction) => Promise<boolean>,
): Promise<boolean> {
	GuildRow.forget(guildId);
	const deleted = await db().transaction(async (trx) => {
		if (onlyIf && !(await onlyIf(trx))) return false;
		for (const { name, serverColumn } of tableList())
			if (serverColumn)
				await trx(name)
					.where({ [serverColumn]: guildId })
					.del();
		return true;
	});
	// a load that ran during the transaction may have cached the old row
	GuildRow.forget(guildId);
	return deleted;
}

async function processGuildDeletion(
	deps: GuildDeletionDeps,
	guildId: string,
	expected: number,
	retry: (deleteAfter: number, ms: number) => void,
): Promise<void> {
	const retryAt = Date.now() + RETRY_MS;
	const claimed = await pendingDeletions()
		.where({ guild_id: guildId, delete_after: expected })
		.update({ delete_after: retryAt });
	if (claimed === 0) return; // canceled, rescheduled, or another process has it

	let present: boolean;
	try {
		present = deps.inCache(guildId) || (await deps.isBotInGuild(guildId));
	} catch (e) {
		// can't tell (Discord outage): keep the row, try again later
		log.warn("membership check failed, retrying later", {
			guild: guildId,
			err: e,
		});
		guildDataDeletion("retry");
		retry(retryAt, RETRY_MS);
		return;
	}
	if (present) {
		guildDataDeletion("still_member");
		await pendingDeletions()
			.where({ guild_id: guildId, delete_after: retryAt })
			.del();
		log.info("still a member, data deletion canceled", {
			guild: guildId,
		});
		testEvent({
			event: "guildDataKept",
			guild: guildId,
			why: "stillMember",
		});
		return;
	}
	// The answer may be stale by now: a rejoin while Discord was asked deletes the row
	// (GuildDeletions.cancel), a newer removal changes it. So the data goes only together with
	// the row this check claimed, in one transaction; a cancel waits for it or wins.
	const deleted = await deleteGuildData(
		guildId,
		async (trx) =>
			(await trx<PendingDeletion>("guild_deletions")
				.where({ guild_id: guildId, delete_after: retryAt })
				.del()) > 0,
	);
	if (!deleted) {
		log.info("canceled or rescheduled during the check, data kept", {
			guild: guildId,
		});
		testEvent({
			event: "guildDataKept",
			guild: guildId,
			why: "changedDuringCheck",
		});
		return;
	}
	guildDataDeletion("deleted");
	retentionDeleted("guild_data", 1);
	log.info("data deleted", { guild: guildId });
	testEvent({ event: "guildDataDeleted", guild: guildId });
}

// ---- startup reconciliation -----------------------------------------------------------

/** `reconcileRemovedGuilds` in the config: "dry-run" only logs what it would schedule. */
type ReconcileMode = "on" | "dry-run" | "off";

type ReconcileOptions = {
	mode: ReconcileMode;
	/** The bot's total shard count (the edge's, from its hello). */
	shardCount: () => number;
};

/**
 * Schedule a deletion for each server with stored data on one of `shards` (this process's,
 * each after its READY) that the bot isn't in: it was removed while this process wasn't
 * connected. Servers with a pending deletion keep theirs (no reset of the delay).
 *
 * The rows get the usual delay. A run that schedules up to ARM_MAX also sets their timers,
 * as a GUILD_DELETE does (a few servers removed during a deploy); a larger one (the first
 * run, which finds every server ever left) leaves them to the first bot process's hourly
 * sweep, which checks them with Discord one a second. Reads RECONCILE_PAGE ids per query with
 * a pause after each, so that first run doesn't load the database either.
 * Idempotent; safe with several processes (their shards are disjoint, and the inserts
 * ignore a row that exists).
 */
async function reconcileGuildDeletions(
	opts: ReconcileOptions,
	deletions: ReconcileDeps,
	shards: ReadonlySet<number>,
): Promise<number> {
	if (opts.mode === "off" || !shards.size) return 0;
	const dry = opts.mode === "dry-run";
	const shardCount = opts.shardCount();
	const seen = new Set<string>();
	let scheduled = 0;
	const toArm: [string, number][] = [];
	for (const { name, serverColumn: column, reconcile } of tableList()) {
		if (!column || !reconcile) continue;
		let after = "";
		for (;;) {
			const ids = await loadServerIdPage(name, column, after);
			if (!ids.length) break;
			after = ids[ids.length - 1]!;
			const gone = ids.filter(
				(id) =>
					!seen.has(id) &&
					// other ids are never checked with Discord: error reports from no
					// server are stored under "0" (report-error.ts NO_GUILD)
					isSnowflake(id) &&
					shards.has(shardOfGuild(id, shardCount)) &&
					!deletions.present(id),
			);
			for (const id of gone) seen.add(id);
			if (gone.length) {
				const { due, deleteAfter } = await scheduleMissing(
					opts,
					deletions,
					gone,
					dry,
				);
				// timers only for a small run (see above): once it's larger, none are set
				if (
					deleteAfter !== undefined &&
					scheduled + due.length <= ARM_MAX
				)
					for (const id of due) toArm.push([id, deleteAfter]);
				scheduled += due.length;
				guildReconciled(dry ? "dry_run" : "scheduled", due.length);
			}
			if (ids.length < RECONCILE_PAGE) break;
			await sleep(RECONCILE_PAUSE_MS, { unref: true });
		}
	}
	if (scheduled <= ARM_MAX)
		for (const [id, at] of toArm) deletions.armIfIdle(id, at);
	return scheduled;
}

/** Up to RECONCILE_PAGE distinct server ids from a table's server column, after `after`. */
async function loadServerIdPage(
	table: string,
	column: string,
	after: string,
): Promise<string[]> {
	return (
		(await db()(table)
			.distinct({ id: column })
			.where(column, ">", after)
			.orderBy(column)
			.limit(RECONCILE_PAGE)) as { id: string }[]
	).map((r) => String(r.id));
}

/**
 * Records a pending deletion for each server of `gone` that has none and still isn't
 * present, and logs each. Returns those servers (`due`), and their `deleteAfter` when rows
 * were inserted (not in a dry run, which only logs).
 */
async function scheduleMissing(
	opts: ReconcileOptions,
	deletions: ReconcileDeps,
	gone: string[],
	dry: boolean,
): Promise<{ due: string[]; deleteAfter?: number }> {
	const pending = new Set(
		(
			await pendingDeletions()
				.whereIn("guild_id", gone)
				.select("guild_id")
		).map((r) => r.guild_id),
	);
	// checked again right before the insert: a join may have come meanwhile
	const due = gone.filter((id) => !pending.has(id) && !deletions.present(id));
	if (dry || !due.length) {
		logScheduled(due, dry);
		return { due };
	}
	const deleteAfter = Date.now() + GUILD_DELETE_DELAY_MS;
	await pendingDeletions()
		.insert(due.map((id) => ({ guild_id: id, delete_after: deleteAfter })))
		.onConflict("guild_id")
		.ignore();
	// a join during the insert: its cancel may have run before the row existed
	for (const id of due)
		if (deletions.present(id))
			deletions.cancel(id).catch((e: unknown) =>
				log.error("canceling the data deletion failed", {
					guild: id,
					err: e,
				}),
			);
	logScheduled(due, dry);
	return { due, deleteAfter };
}

/** Logs each server the reconciliation scheduled (or, in a dry run, would schedule). */
function logScheduled(due: readonly string[], dry: boolean): void {
	for (const id of due) {
		log.info(
			dry
				? "not in READY, data deletion not scheduled (dry run)"
				: "not in READY, data deletion scheduled",
			{ guild: id },
		);
		testEvent({
			event: "guildDataScheduled",
			guild: id,
			why: dry ? "notInReadyDryRun" : "notInReady",
		});
	}
}

/** What the reconciliation needs of the process's GuildDeletions. */
type ReconcileDeps = {
	/** The guild is in this process's guild state: listed by READY (unavailable too) or joined since (GuildDeletionDeps.inCache). */
	present: (guildId: string) => boolean;
	cancel: (guildId: string) => Promise<void>;
	/** sets the check's timer for a new pending deletion, unless the guild has one */
	armIfIdle: (guildId: string, deleteAfter: number) => void;
};

/** reconcileGuildDeletions once per shard (GuildDeletions.reconciler). */
function guildReconciler(
	opts: ReconcileOptions,
	deletions: ReconcileDeps,
): (shardId: number) => void {
	const done = new Set<number>();
	const waiting = new Set<number>();
	let running = false;
	const run = () => {
		if (running || !waiting.size) return;
		running = true;
		const shards = new Set(waiting);
		waiting.clear();
		for (const id of shards) done.add(id);
		const started = Date.now();
		reconcileGuildDeletions(opts, deletions, shards)
			.then((n) => {
				log.info("reconciled with READY", {
					shards: [...shards].join(","),
					mode: opts.mode,
					scheduled: n,
					ms: Date.now() - started,
				});
				testEvent({
					event: "guildsReconciled",
					shards: [...shards],
					scheduled: n,
				});
			})
			.catch((e: unknown) =>
				log.error("reconciling with READY failed", {
					shards: [...shards].join(","),
					err: e,
				}),
			)
			.finally(() => {
				running = false;
				run();
			});
	};
	return (shardId) => {
		if (opts.mode === "off" || done.has(shardId)) return;
		waiting.add(shardId);
		run();
	};
}
