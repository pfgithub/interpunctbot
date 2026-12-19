// Timed events: autodeletes, and framework features' timed events (reminders, ticket autoclose).
//
// - Due in less than MEMORY_THRESHOLD_MS: a setTimeout in the process that queued it. Lost on a
//   restart (a few seconds of autodeletes, acceptable).
// - Otherwise a row in `timed_events`, which survives restarts. Queueing is one INSERT.
//
// One scheduler (start({ scheduler: true }), in the first bot process) owns the
// whole table: the events only make REST calls, which work from any process. It sleeps until
// the next known due time (at most POLL_MS, so rows other processes insert are seen in time),
// then claims everything due in batches with one statement per batch
//     UPDATE … SET completed = true, status = 'LOAD' WHERE id IN (SELECT id … due LIMIT n) RETURNING *
// and runs each batch with bounded concurrency before claiming the next. Claim-then-run is
// at-most-once: an event claimed by a process that dies before running it is not retried
// (its row stays at status LOAD until the purge).
//
// Finished rows: successes (and "already gone" Discord errors) are deleted right away, one
// statement per batch; other errors keep their row (status ERROR) for the 7-day purge.
// Cancellation (cancelByKey) marks pending rows CANCELED, so the claim skips them,
// and clears matching in-memory timers.

import { deleteInBatches } from "../db/batch-delete";
import { db } from "../db/connection";
import { countRows } from "../db/count-rows";
import type { RowOf } from "../db/tables";
import type { Knex } from "knex";
import {
	type EventContent,
	eventKind,
	readEventContent,
} from "./run-timed-event";
import { ErrorContext, reportError } from "../observability/report-error";
import { isExpectedDiscordError } from "./expected-discord-errors";
import { logger } from "../observability/log";
import * as metrics from "../observability/bot-metrics";
import { testEvent } from "../observability/test-events";
import { HOUR, MINUTE, SECOND, WEEK } from "../lib/time-units";
import { every } from "../lib/every";

const log = logger("timed events");

/** Events due sooner than this stay in memory only. */
const MEMORY_THRESHOLD_MS = MINUTE;
/** The scheduler checks the table at least this often (for rows other processes inserted). */
const POLL_MS = 30 * SECOND;
const CLAIM_BATCH = 500;
/** Rows canceled per statement (cancelDeletesInChannel). */
const CANCEL_BATCH = 500;
/** The overdue gauge counts events later than this. */
const OVERDUE_MS = 5 * MINUTE;
/** Events of a batch run at once; @discordjs/rest queues requests per rate-limit bucket on top. */
const RUN_CONCURRENCY = 10;

const eventsTable = (): Knex.QueryBuilder<StoredEvent, StoredEvent[]> =>
	db()<StoredEvent, StoredEvent[]>("timed_events");
/**
 * The rows not run or canceled yet. The literal `completed = false` (not a bound parameter)
 * lets SQLite use the partial index on (due_at) where completed = false.
 */
const pendingEvents = () => eventsTable().whereRaw("completed = false");

/**
 * The longest key a timed event can have, in UTF-16 units (`key` is a varchar(100); Postgres
 * counts code points, which are never more).
 */
export const MAX_EVENT_KEY = 100;

export interface QueuedEvent extends EventToRun {
	/**
	 * What finds it again, to cancel it (cancelByKey) or see that it waits (isScheduled):
	 * e.g. a user's pending reminders, or the pending autodelete of one message.
	 */
	key: string;
}
export type EventToRun = {
	guildId: string;
	content: EventContent;
};

/** NEW until claimed (LOAD) or canceled (CANCELED); once run, deleted (success) or kept for the purge (ERROR) */
type EventStatus = "NEW" | "LOAD" | "ERROR" | "CANCELED";
/** A `timed_events` row (db/tables.ts); `event` is its EventContent as JSON. */
type StoredEvent = Omit<RowOf<"timed_events">, "status"> & {
	status?: EventStatus | null;
};

/** Runs one event's content (src/jobs/run-timed-event.ts); `due`: when it was due (ms). */
export type RunEvent = (event: EventToRun, due: number) => Promise<void>;

/** The timed events of one bot process: its in-memory timers, and the scheduler if it runs one. */
export class TimedEvents {
	/** Pending in-memory timers by key; an entry is removed when it fires or is canceled. */
	private readonly memoryEvents = new Map<
		string,
		Map<NodeJS.Timeout, QueuedEvent & { at: number }>
	>();
	private schedulerEnabled = false;
	private stopping = false;
	private wake: { timer: NodeJS.Timeout; at: number } | null = null;
	private ticking = false;
	/** The earliest event time queued while a tick was running. */
	private notedDuringTick: number | null = null;
	/** stop the purge's and the pending gauge's timers */
	private readonly stopTimers: (() => void)[] = [];

	constructor(private readonly run: RunEvent) {}

	// ---- in-memory events (< MEMORY_THRESHOLD_MS) ------------------------------------

	private queueMemoryEvent(event: QueuedEvent, fromNowMs: number): void {
		const at = Date.now() + fromNowMs;
		metrics.timedEventQueued("memory", eventKind(event.content));
		const timer = setTimeout(() => {
			this.forgetMemoryEvent(event.key, timer);
			metrics.timedEventStarted("memory", at);
			void this.runEvent(event, at).then((ok) =>
				testEvent({
					event: "memoryTimedEventRan",
					guild: event.guildId,
					kind: eventKind(event.content),
					ok,
				}),
			);
		}, fromNowMs);
		let timers = this.memoryEvents.get(event.key);
		if (!timers)
			this.memoryEvents.set(
				event.key,
				(timers = new Map<
					NodeJS.Timeout,
					QueuedEvent & { at: number }
				>()),
			);
		timers.set(timer, { ...event, at });
	}

	private forgetMemoryEvent(key: string, timer: NodeJS.Timeout): void {
		const timers = this.memoryEvents.get(key);
		if (!timers?.delete(timer)) return;
		if (timers.size === 0) this.memoryEvents.delete(key);
		clearTimeout(timer);
		metrics.timedEventMemoryDone();
	}

	// ---- queue / cancel --------------------------------------------------------------

	async cancelByKey(key: string): Promise<void> {
		for (const timer of [...(this.memoryEvents.get(key)?.keys() ?? [])])
			this.forgetMemoryEvent(key, timer);
		await pendingEvents().where({ key }).update({
			completed: true,
			status: "CANCELED",
			completed_at: Date.now(),
		});
	}

	/**
	 * Whether an event with this key waits to run: a row, or a timer of this process
	 * (other processes' timers aren't seen).
	 */
	async isScheduled(key: string): Promise<boolean> {
		if (this.memoryEvents.has(key)) return true;
		const row = await pendingEvents().where({ key }).first("id");
		return row !== undefined;
	}

	/**
	 * The events of `guildId` waiting to run whose key starts with `keyPrefix`, soonest
	 * first: its rows, and this process's timers (other processes' timers aren't seen).
	 */
	async pendingWithKey(
		guildId: string,
		keyPrefix: string,
	): Promise<{ key: string; due: number; content: EventContent }[]> {
		const found: { key: string; due: number; content: EventContent }[] = [];
		for (const [key, timers] of this.memoryEvents)
			if (key.startsWith(keyPrefix))
				for (const ev of timers.values())
					if (ev.guildId === guildId)
						found.push({ key, due: ev.at, content: ev.content });
		// LIKE's wildcards in the prefix are escaped; the prefix check below is the exact one
		const like = keyPrefix.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
		const rows = await pendingEvents()
			.where({ guild_id: guildId })
			.andWhereRaw("key like ? escape '\\'", [like])
			.select("key", "due_at", "event");
		for (const r of rows)
			if (r.key?.startsWith(keyPrefix))
				found.push({
					key: r.key,
					due: Number(r.due_at),
					content: readEventContent(r.event, guildId),
				});
		return found.sort((a, b) => a.due - b.due);
	}

	/**
	 * Cancel every pending autodelete (delete_message event) of a guild in one channel, in
	 * memory and in the database. Returns how many were canceled.
	 */
	async cancelDeletesInChannel(
		guildId: string,
		channelId: string,
	): Promise<number> {
		let n = 0;
		for (const [key, timers] of [...this.memoryEvents]) {
			for (const [timer, ev] of [...timers]) {
				if (
					ev.guildId === guildId &&
					ev.content.kind === "delete_message" &&
					ev.content.channel_id === channelId
				) {
					this.forgetMemoryEvent(key, timer);
					n++;
				}
			}
		}
		// a guild's pending rows (index on guild_id); the channel is inside the JSON
		const rows = await pendingEvents()
			.where({ guild_id: guildId })
			.select("id", "event");
		const ids = rows
			.filter((r) => {
				const c = readEventContent(r.event, guildId);
				return (
					c.kind === "delete_message" && c.channel_id === channelId
				);
			})
			.map((r) => r.id);
		for (let i = 0; i < ids.length; i += CANCEL_BATCH) {
			n += await pendingEvents()
				.whereIn("id", ids.slice(i, i + CANCEL_BATCH))
				.update({
					completed: true,
					status: "CANCELED",
					completed_at: Date.now(),
				});
		}
		return n;
	}

	async queue(event: QueuedEvent, fromNowMs: number): Promise<void> {
		if (fromNowMs < MEMORY_THRESHOLD_MS) {
			this.queueMemoryEvent(event, fromNowMs);
			return;
		}

		if (event.key.length > MAX_EVENT_KEY)
			throw new Error("timed event key too long");

		const time = Date.now() + fromNowMs;
		const row: Omit<StoredEvent, "id"> = {
			guild_id: event.guildId,
			due_at: time,
			event: JSON.stringify(event.content),
			completed: false,
			created_at: Date.now(),
			started_at: null,
			completed_at: null,
			status: "NEW",
			key: event.key,
		};
		await eventsTable().insert(row);
		metrics.timedEventQueued("db", eventKind(event.content));
		// the scheduler in this process wakes earlier if needed; one in another process sees
		// the row on its next poll (at most POLL_MS later, and the event is MEMORY_THRESHOLD_MS away)
		this.noteEventAt(time);
	}

	// ---- the scheduler ---------------------------------------------------------------

	private noteEventAt(time: number): void {
		if (!this.schedulerEnabled || this.stopping) return;
		if (this.ticking) {
			this.notedDuringTick = Math.min(
				time,
				this.notedDuringTick ?? Infinity,
			);
			return;
		}
		this.armAt(time);
	}

	/** Wake at `at` unless already waking earlier. */
	private armAt(at: number): void {
		if (this.wake && this.wake.at <= at) return;
		if (this.wake) clearTimeout(this.wake.timer);
		const ms = Math.max(0, at - Date.now());
		this.wake = {
			at,
			timer: setTimeout(() => {
				this.wake = null;
				this.tick();
			}, ms),
		};
	}

	private tick(): void {
		if (this.ticking || this.stopping) return;
		this.ticking = true;
		if (this.wake) {
			clearTimeout(this.wake.timer);
			this.wake = null;
		}
		let next: number = Date.now() + POLL_MS;
		(async () => {
			await this.runDueEvents();
			const first = await nextPendingTime();
			if (first != null) next = Math.min(next, first);
		})()
			.catch((e: unknown) => {
				reportError(undefined, "timed-events", e, {
					kind: "scheduler",
				});
			})
			.finally(() => {
				this.ticking = false;
				if (this.stopping) return;
				if (this.notedDuringTick != null)
					next = Math.min(next, this.notedDuringTick);
				this.notedDuringTick = null;
				this.armAt(next);
			});
	}

	/** Claim and run everything that is due, a batch at a time. */
	private async runDueEvents(): Promise<void> {
		let total = 0;
		let claims = 0;
		while (!this.stopping) {
			const batch = await claimDueEvents();
			claims++;
			if (batch.length === 0) break;
			total += batch.length;
			await this.runBatch(batch);
			if (batch.length < CLAIM_BATCH) break;
		}
		if (total > 0) {
			// info only for a backlog (more than one batch); a quiet run is debug
			const fields = { events: total, claims };
			if (total >= CLAIM_BATCH) log.info("ran due events", fields);
			else log.debug("ran due events", fields);
			testEvent({ event: "timedEventsRan", count: total, claims });
		}
	}

	private async runBatch(batch: StoredEvent[]): Promise<void> {
		const done: number[] = [];
		const failed: number[] = [];
		let i = 0;
		const worker = async () => {
			while (i < batch.length) {
				// in bounds: checked just above, with no await in between
				const row = batch[i++]!;
				const time = Number(row.due_at);
				metrics.timedEventStarted("db", time);
				const content = readEventContent(row.event, row.guild_id);
				const ok = await this.runEvent(
					{ guildId: row.guild_id, content },
					time,
				);
				(ok ? done : failed).push(row.id);
			}
		};
		await Promise.all(
			Array.from(
				{ length: Math.min(RUN_CONCURRENCY, batch.length) },
				worker,
			),
		);
		if (done.length > 0) await eventsTable().whereIn("id", done).del();
		if (failed.length > 0)
			await eventsTable().whereIn("id", failed).update({
				status: "ERROR",
				completed_at: Date.now(),
			});
	}

	/**
	 * Run one event (due at `due`, ms); never throws. True if it worked or failed in an
	 * expected way (target already gone).
	 */
	private async runEvent(event: EventToRun, due: number): Promise<boolean> {
		try {
			await this.run(event, due);
			metrics.timedEventFinished(eventKind(event.content), "ok");
			return true;
		} catch (e) {
			// the target message/channel being gone already is expected, not an error
			const expected = isExpectedDiscordError(e);
			metrics.timedEventFinished(
				eventKind(event.content),
				expected ? "expected_error" : "error",
			);
			if (!expected)
				reportError(
					event.guildId,
					"timed-events",
					e,
					eventErrorContext(event),
				);
			return expected;
		}
	}

	/**
	 * Start the scheduler (in one process only) with the hourly purge and the pending-events
	 * gauge; again does nothing. Other processes only queue events.
	 */
	startScheduler(): void {
		if (this.schedulerEnabled) return;
		this.schedulerEnabled = true;
		this.tick(); // overdue events from before a restart run right away, in batches
		this.startPurgingCompletedEvents();
	}

	/** Shutdown: claim nothing more (events already claimed finish if the process lives long enough). */
	stop(): void {
		this.stopping = true;
		if (this.wake) clearTimeout(this.wake.timer);
		this.wake = null;
		for (const stop of this.stopTimers) stop();
	}

	private startPurgingCompletedEvents(): void {
		const run = () => {
			purgeCompletedEvents()
				.then((n) => {
					if (n > 0)
						log.info("deleted completed events", { events: n });
					testEvent({ event: "timedEventsPurged", count: n });
				})
				.catch((e: unknown) => {
					reportError(undefined, "timed-events", e, {
						kind: "purge",
					});
				});
		};
		// a while after startup, then hourly
		this.stopTimers.push(every(HOUR, run, 5 * MINUTE));
		if (metrics.metricsEnabled()) {
			const count = (): void => {
				countPendingEvents()
					.then(metrics.timedEventsInDb)
					.catch((e: unknown) => {
						log.warn("counting pending events failed", { err: e });
					});
			};
			this.stopTimers.push(every(MINUTE, count, 0));
		}
	}
}

async function nextPendingTime(): Promise<number | null> {
	const row = await pendingEvents()
		.orderBy("due_at", "asc")
		.select("due_at")
		.first();
	return row ? Number(row.due_at) : null;
}

/**
 * Mark up to CLAIM_BATCH due events as started and return them. One statement; the outer
 * `completed = false` makes a second concurrent claimer (Postgres re-checks it after
 * waiting for the row lock) skip rows the first one took.
 */
async function claimDueEvents(): Promise<StoredEvent[]> {
	const now = Date.now();
	const rows = await pendingEvents()
		.whereIn(
			"id",
			pendingEvents()
				.select("id")
				.where("due_at", "<=", now)
				.orderBy("due_at", "asc")
				.limit(CLAIM_BATCH),
		)
		.update(
			{
				completed: true,
				status: "LOAD",
				started_at: now,
			},
			"*",
		);
	return rows.sort((a, b) => Number(a.due_at) - Number(b.due_at));
}

function eventErrorContext(event: EventToRun): ErrorContext {
	const c = event.content;
	// ids only: never a feature event's data (a reminder's text)
	if (c.kind === "delete_message")
		return {
			kind: c.kind,
			channel_id: c.channel_id,
			message_id: c.message_id,
		};
	return { kind: eventKind(c) };
}

// Completed rows are only kept for diagnostics; without a purge the table grows forever
// (one row per autodelete). Delete completed events whose time is
// more than a week ago, in batches so a large backlog doesn't hold a long lock.
const PURGE_COMPLETED_AFTER_MS = WEEK;
async function purgeCompletedEvents(): Promise<number> {
	const cutoff = Date.now() - PURGE_COMPLETED_AFTER_MS;
	return deleteInBatches("timed_events", (q) =>
		q.where({ completed: true }).where("due_at", "<", cutoff),
	);
}

/** Uncompleted events in the table (every process's), and those more than OVERDUE_MS late. */
async function countPendingEvents(): Promise<{
	pending: number;
	overdue: number;
}> {
	// both use the partial index (pendingEvents)
	return {
		pending: await countRows(pendingEvents().count({ n: "*" })),
		overdue: await countRows(
			pendingEvents()
				.where("due_at", "<", Date.now() - OVERDUE_MS)
				.count({ n: "*" }),
		),
	};
}
