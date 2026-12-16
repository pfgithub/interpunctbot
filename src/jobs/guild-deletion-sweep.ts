// The pending deletions of src/jobs/guild-deletion.ts: their rows, the check of one that is
// due (is the bot really not in the server? then its data goes) and the sweep that checks
// the due ones, at startup and hourly.
import { db } from "../db/connection";
import type { RowOf } from "../db/tables";
import { deleteGuildData } from "../db/guild-data";
import { logger } from "../observability/log";
import {
	guildDataDeletion,
	retentionDeleted,
} from "../observability/bot-metrics";
import { testEvent } from "../observability/test-events";
import { sleep } from "../lib/sleep";
import { every } from "../lib/every";
import { HOUR, MINUTE, SECOND } from "../lib/time-units";

const log = logger("guilds");

/** How long after a removal its data is deleted (once Discord confirms it). */
export const GUILD_DELETE_DELAY_MS = 10 * MINUTE;
/** After a failed check (Discord or the database unreachable), try again this much later. */
export const RETRY_MS = HOUR;
const SWEEP_INTERVAL_MS = HOUR;
/** The sweep's pause between two due deletions: at most one membership check a second. */
const SWEEP_GAP_MS = SECOND;
/**
 * The startup sweep sets a timer for at most this many deletions that aren't due yet; the
 * hourly sweep (paced) takes the rest. A timer fires its check at once, unpaced.
 */
export const ARM_MAX = 100;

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
export const pendingDeletions = () => db()<PendingDeletion>("guild_deletions");

/** The guild timers of the process's GuildDeletions (src/jobs/guild-deletion.ts). */
export type GuildTimers = {
	/** Sets the guild's timer: the check of its deletion due at `deleteAfter`, in `ms`. */
	arm: (guildId: string, deleteAfter: number, ms: number) => void;
	/** Whether the guild has a timer. */
	has: (guildId: string) => boolean;
};

/**
 * processGuildDeletion for one guild, its failure logged (its row stays claimed, so a later
 * sweep retries it); `arm` sets the guild's retry timer.
 */
export async function checkAndDelete(
	deps: GuildDeletionDeps,
	guildId: string,
	deleteAfter: number,
	arm: GuildTimers["arm"],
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

/**
 * Process the pending deletions that are due, one at a time, SWEEP_GAP_MS apart; with
 * `armFuture`, also set timers for (up to ARM_MAX of) the ones that aren't due yet (at
 * startup, for removals just before a restart).
 */
async function sweepGuildDeletions(
	deps: GuildDeletionDeps,
	timers: GuildTimers,
	armFuture: boolean,
): Promise<void> {
	const now = Date.now();
	const rows = await pendingDeletions().orderBy("delete_after").select("*");
	let armed = 0;
	let due = 0;
	for (const row of rows) {
		const at = Number(row.delete_after);
		if (at <= now) {
			if (due) await sleep(SWEEP_GAP_MS, { unref: true });
			due++;
			// a failure is logged: the others are still due
			await checkAndDelete(deps, row.guild_id, at, timers.arm);
		} else if (armFuture && armed < ARM_MAX && !timers.has(row.guild_id)) {
			armed++;
			timers.arm(row.guild_id, at, at - now);
		}
	}
	testEvent({ event: "guildDeletionsSwept", due, armed });
}

/** Sweeps the pending deletions now (arming those not due yet), then hourly. */
export function startSweeping(
	deps: GuildDeletionDeps,
	timers: GuildTimers,
): void {
	// a sweep can take longer than the interval (one check a second): don't start a second
	let running = false;
	const sweep = (armFuture: boolean) => {
		if (running) return;
		running = true;
		sweepGuildDeletions(deps, timers, armFuture)
			.catch((e: unknown) =>
				log.error("sweeping pending deletions failed", { err: e }),
			)
			.finally(() => (running = false));
	};
	sweep(true);
	every(SWEEP_INTERVAL_MS, () => sweep(false));
}
