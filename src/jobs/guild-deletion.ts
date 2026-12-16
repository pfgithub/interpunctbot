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
//
// This file is each process's scheduler: its per-guild timers and queues, and the
// removals and rejoins. The check and the sweep are in ./guild-deletion-sweep.ts, the
// reconciliation in ./guild-deletion-reconcile.ts.
import { logger } from "../observability/log";
import { testEvent } from "../observability/test-events";
import { MINUTE } from "../lib/time-units";
import {
	checkAndDelete,
	GUILD_DELETE_DELAY_MS,
	pendingDeletions,
	RETRY_MS,
	startSweeping,
	type GuildDeletionDeps,
} from "./guild-deletion-sweep";
import {
	guildReconciler,
	type ReconcileDeps,
	type ReconcileOptions,
} from "./guild-deletion-reconcile";

const log = logger("guilds");

/** After a failed insert of a removal, try again this much later, doubling up to RETRY_MS. */
const SCHEDULE_RETRY_MS = MINUTE;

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
	let sweepStarted = false;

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

	function startSweep(): void {
		if (sweepStarted) return;
		sweepStarted = true;
		startSweeping(deps, { arm, has: (guildId) => timers.has(guildId) });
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
