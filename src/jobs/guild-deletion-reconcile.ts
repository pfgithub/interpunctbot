// The startup reconciliation of src/jobs/guild-deletion.ts: a server the bot was removed
// from while its bot process was down has no GUILD_DELETE, so each bot process, after each
// of its shards' first READY, gives a pending deletion to every server with stored data on
// that shard that READY didn't list.
import type { Config } from "../config";
import { db } from "../db/connection";
import { tableList } from "../db/tables";
import { isSnowflake, shardOfGuild } from "../lib/snowflake";
import { sleep } from "../lib/sleep";
import { SECOND } from "../lib/time-units";
import { logger } from "../observability/log";
import { guildReconciled } from "../observability/bot-metrics";
import { testEvent } from "../observability/test-events";
import {
	ARM_MAX,
	GUILD_DELETE_DELAY_MS,
	pendingDeletions,
} from "./guild-deletion-sweep";

const log = logger("guilds");

/** Stored server ids read per query, and the pause after each query. */
const RECONCILE_PAGE = 500;
const RECONCILE_PAUSE_MS = SECOND;

export type ReconcileOptions = {
	/** `reconcileRemovedGuilds` in the config: "dry-run" only logs what it would schedule. */
	mode: Config["reconcileRemovedGuilds"];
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
export type ReconcileDeps = {
	/** The guild is in this process's guild state: listed by READY (unavailable too) or joined since (GuildDeletionDeps.inCache). */
	present: (guildId: string) => boolean;
	cancel: (guildId: string) => Promise<void>;
	/** sets the check's timer for a new pending deletion, unless the guild has one */
	armIfIdle: (guildId: string, deleteAfter: number) => void;
};

/** reconcileGuildDeletions once per shard (GuildDeletions.reconciler). */
export function guildReconciler(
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
