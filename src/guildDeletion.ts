// Deleting a server's data after the bot is removed from it (privacy policy, /privacy).
//
// Not right away: at startup Discord sends a GUILD_DELETE for every server that removed the
// bot while it was offline, and a GUILD_DELETE can also be wrong (or followed by a quick
// re-invite). So a removal is recorded in `guild_deletions`, and after GUILD_DELETE_DELAY_MS
// the bot asks Discord's REST API whether it really isn't in the server, and only then
// deletes the data (Database.deleteAllData). A rejoin (GUILD_CREATE) cancels it.
//
// The pending deletions are in the database, so they survive a restart: on startup one
// shard (startGuildDeletionSweep) processes those that are due, and checks hourly.
// Transport-agnostic: the caller passes how to ask Discord (`GuildDeletionDeps`).
import { globalKnex } from "./db";
import Database from "./Database";
import { log } from "./log";
import { guildDataDeletion, retentionDeleted } from "./metrics";

const GUILD_DELETE_DELAY_MS = 10 * 60 * 1000;
/** After a failed check (Discord or the database unreachable), try again this much later. */
const RETRY_MS = 60 * 60 * 1000;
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
const timers = new Map<string, NodeJS.Timeout>();

function arm(
	deps: GuildDeletionDeps,
	guildId: string,
	deleteAfter: number,
	ms: number,
): void {
	clearTimeout(timers.get(guildId));
	const timer = setTimeout(() => {
		timers.delete(guildId);
		processGuildDeletion(deps, guildId, deleteAfter).catch((e) =>
			log.error("[guild] deletion check failed", {
				guild: guildId,
				err: e,
			}),
		);
	}, ms);
	timer.unref?.();
	timers.set(guildId, timer);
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
): Promise<void> {
	return inOrder(guildId, async () => {
		const deleteAfter = Date.now() + GUILD_DELETE_DELAY_MS;
		await table()
			.insert({ guild_id: guildId, delete_after: deleteAfter })
			.onConflict("guild_id")
			.merge();
		arm(deps, guildId, deleteAfter, GUILD_DELETE_DELAY_MS);
		log.info("[guild] left, data deletion scheduled", { guild: guildId });
	});
}

/**
 * The bot joined a guild (a GUILD_CREATE after startup, not the initial ones for every
 * guild): a pending deletion for it is canceled.
 */
export function cancelGuildDeletion(guildId: string): Promise<void> {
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
 * shards or a newer GUILD_DELETE don't process it twice), check with Discord, then delete.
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
	if (claimed === 0) return; // canceled, rescheduled, or another shard has it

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
	await new Database(guildId).deleteAllData();
	guildDataDeletion("deleted");
	retentionDeleted("guild_data", 1);
	await table().where({ guild_id: guildId, delete_after: retryAt }).del();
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
/** Pending deletions from before a restart: now, then hourly. Call this on one shard. */
export function startGuildDeletionSweep(deps: GuildDeletionDeps): void {
	if (sweepTimer) return;
	const sweep = (armFuture: boolean) => {
		sweepGuildDeletions(deps, { armFuture }).catch((e) =>
			log.error("[guild] pending deletion sweep failed", { err: e }),
		);
	};
	sweep(true);
	sweepTimer = setInterval(() => sweep(false), SWEEP_INTERVAL_MS);
	sweepTimer.unref?.();
}
