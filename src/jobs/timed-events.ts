import { tryParse } from "../db/guild-row";
import { globalKnex } from "../db/knex";
import type { Knex } from "knex";
import { type EventContent, eventKind } from "./run-timed-event";
import {
	ErrorContext,
	isExpectedDiscordError,
	reportError,
} from "../observability/report-error";
import { log } from "../observability/log";
import * as metrics from "../observability/metrics";

/*
Timed events: autodeletes, and framework features' timed events (reminders, ticket autoclose).

- Due in less than MEMORY_THRESHOLD_MS: a setTimeout in the process that queued it. Lost on a
  restart (a few seconds of autodeletes, acceptable).
- Otherwise a row in `timed_events`, which survives restarts. Queueing is one INSERT.

One scheduler (start({ scheduler: true }), in the first bot process) owns the
whole table: the events only make REST calls, which work from any process. It sleeps until
the next known due time (at most POLL_MS, so rows other processes insert are seen in time),
then claims everything due in batches with one statement per batch
    UPDATE … SET completed = true, status = 'LOAD' WHERE id IN (SELECT id … due LIMIT n) RETURNING *
and runs each batch with bounded concurrency before claiming the next. Claim-then-run is
at-most-once: an event claimed by a process that dies before running it is not retried
(its row stays at status LOAD until the purge).

Finished rows: successes (and "already gone" Discord errors) are deleted right away, one
statement per batch; other errors keep their row (status ERROR) for the 7-day purge.
Cancellation (cancelSearch) marks pending rows CANCELED, so the claim skips them,
and clears matching in-memory timers.
*/

/** Events due sooner than this stay in memory only. */
const MEMORY_THRESHOLD_MS = 60 * 1000;
/** The scheduler checks the table at least this often (for rows other processes inserted). */
const POLL_MS = 30 * 1000;
const CLAIM_BATCH = 500;
/** Events of a batch run at once; @discordjs/rest queues requests per rate-limit bucket on top. */
const RUN_CONCURRENCY = 10;

const eventsTable = (): Knex.QueryBuilder<DBEvent, DBEvent[]> =>
	globalKnex!<DBEvent, DBEvent[]>("timed_events");

export interface TimedEvent extends TimedEventExclSearch {
	// for cancelSearch, e.g. a user's pending reminders, or the pending
	// autodelete of one message
	search: string;
}
export type TimedEventExclSearch = {
	for_guild: string;
	content: EventContent;
};

type DBEvent = {
	id: number;
	for_guild: string;
	time: `${number}`;
	event: string; // EventContent
	completed: boolean;

	created_time: null | `${string}`;
	started_at_time: null | `${string}`;
	completed_at_time: null | `${string}`;
	status:
		| null
		| "NEW"
		| "LOAD"
		| "SUCCESS"
		| "ERROR"
		| "CANCELED"
		| "unsupported"; // MAX LEN 10
	error_id: null | number;
	search: null | string; // MAX LEN 100
};

/** Runs one event's content (src/jobs/run-timed-event.ts); `due`: when it was due (ms). */
export type RunEvent = (
	event: TimedEventExclSearch,
	due: number,
) => Promise<void>;

/** The timed events of one bot process: its in-memory timers, and the scheduler if it runs one. */
export class TimedEvents {
	/** Pending in-memory timers by search string; an entry is removed when it fires or is canceled. */
	private readonly memoryEvents = new Map<
		string,
		Map<NodeJS.Timeout, TimedEvent>
	>();
	private schedulerEnabled = false;
	private stopping = false;
	private wake: { timer: NodeJS.Timeout; at: number } | null = null;
	private ticking = false;
	/** The earliest event time queued while a tick was running. */
	private notedDuringTick: number | null = null;
	private readonly intervals: NodeJS.Timeout[] = [];

	constructor(private readonly run: RunEvent) {}

	// ---- in-memory events (< MEMORY_THRESHOLD_MS) ------------------------------------

	private queueMemoryEvent(event: TimedEvent, fromNowMs: number): void {
		const at = Date.now() + fromNowMs;
		metrics.timedEventQueued("memory", eventKind(event.content));
		const timer = setTimeout(() => {
			this.forgetMemoryEvent(event.search, timer);
			metrics.timedEventStarted("memory", at);
			this.runEvent(event, at).catch(() => {
				/* runEvent reports its own errors */
			});
		}, fromNowMs);
		let timers = this.memoryEvents.get(event.search);
		if (!timers)
			this.memoryEvents.set(
				event.search,
				(timers = new Map<NodeJS.Timeout, TimedEvent>()),
			);
		timers.set(timer, event);
	}

	private forgetMemoryEvent(search: string, timer: NodeJS.Timeout): void {
		const timers = this.memoryEvents.get(search);
		if (!timers?.delete(timer)) return;
		if (timers.size === 0) this.memoryEvents.delete(search);
		clearTimeout(timer);
		metrics.timedEventMemoryDone();
	}

	// ---- queue / cancel --------------------------------------------------------------

	async cancelSearch(search: string): Promise<void> {
		for (const timer of [...(this.memoryEvents.get(search)?.keys() ?? [])])
			this.forgetMemoryEvent(search, timer);
		await eventsTable()
			.where({
				completed: false,
				search: search,
			})
			.update({
				completed: true,

				status: "CANCELED",
				completed_at_time: `${Date.now()}`,
			});
	}

	/**
	 * Whether an event with this search waits to run: a row, or a timer of this process
	 * (other processes' timers aren't seen).
	 */
	async isScheduled(search: string): Promise<boolean> {
		if (this.memoryEvents.has(search)) return true;
		const row = await eventsTable()
			.where({ search })
			.whereRaw("completed = false")
			.first("id");
		return row !== undefined;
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
		for (const [search, timers] of [...this.memoryEvents]) {
			for (const [timer, ev] of [...timers]) {
				if (
					ev.for_guild === guildId &&
					ev.content.kind === "delete_message" &&
					ev.content.channel_id === channelId
				) {
					this.forgetMemoryEvent(search, timer);
					n++;
				}
			}
		}
		// a guild's pending rows (index on for_guild); the channel is inside the JSON
		const rows = await eventsTable()
			.where({ for_guild: guildId })
			.whereRaw("completed = false")
			.select("id", "event");
		const ids = rows
			.filter((r) => {
				const c = tryParse<EventContent>(r.event, {
					kind: "corrupted",
				});
				return (
					c?.kind === "delete_message" && c.channel_id === channelId
				);
			})
			.map((r) => r.id);
		for (let i = 0; i < ids.length; i += 500) {
			n += await eventsTable()
				.whereIn("id", ids.slice(i, i + 500))
				.whereRaw("completed = false")
				.update({
					completed: true,
					status: "CANCELED",
					completed_at_time: `${Date.now()}`,
				});
		}
		return n;
	}

	async queue(event: TimedEvent, fromNowMs: number): Promise<void> {
		if (fromNowMs < MEMORY_THRESHOLD_MS) {
			this.queueMemoryEvent(event, fromNowMs);
			return;
		}

		if (event.search.length > 100)
			throw new Error("search string too long"); // postgres counts codepoints

		const time = Date.now() + fromNowMs;
		const row: Omit<DBEvent, "id"> = {
			for_guild: event.for_guild,
			time: `${time}`,
			event: JSON.stringify(event.content),
			completed: false,

			created_time: `${Date.now()}`,
			started_at_time: null,
			completed_at_time: null,
			status: "NEW",
			error_id: null,
			search: event.search,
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
				reportError("0", "timed-events", e, { kind: "scheduler" });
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

	/** Claim and run everything that is due, a batch at a time. Returns how many ran. */
	private async runDueEvents(): Promise<number> {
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
		if (total >= CLAIM_BATCH)
			log.info(
				`[timed-events] ran ${total} due timed events, ${claims} claims`,
			);
		else if (total > 0)
			log.debug(
				`[timed-events] ran ${total} due timed events, ${claims} claims`,
			);
		return total;
	}

	private async runBatch(batch: DBEvent[]): Promise<void> {
		const done: number[] = [];
		const failed: number[] = [];
		let i = 0;
		const worker = async () => {
			while (i < batch.length) {
				// in bounds: checked just above, with no await in between
				const row = batch[i++]!;
				const time = Number(row.time);
				metrics.timedEventStarted("db", time);
				let content = tryParse<EventContent>(row.event, {
					kind: "corrupted",
				});
				if (content == null || typeof content !== "object")
					content = { kind: "corrupted" };
				const ok = await this.runEvent(
					{
						for_guild: String(row.for_guild),
						content,
						search: row.search ?? "",
					},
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
			await eventsTable()
				.whereIn("id", failed)
				.update({
					status: "ERROR",
					completed_at_time: `${Date.now()}`,
				});
	}

	/**
	 * Run one event (due at `due`, ms); never throws. True if it worked or failed in an
	 * expected way (target already gone).
	 */
	private async runEvent(event: TimedEvent, due: number): Promise<boolean> {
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
					event.for_guild,
					"timed-events",
					e,
					eventErrorContext(event),
				);
			return expected;
		}
	}

	/**
	 * Start the scheduler (`scheduler: true`, one process only) with the hourly purge and the
	 * pending-events gauge. Other processes only queue events.
	 */
	start(opts: { scheduler: boolean }): void {
		if (!opts.scheduler || this.schedulerEnabled) return;
		this.schedulerEnabled = true;
		this.tick(); // overdue events from before a restart run right away, in batches
		this.startPurgingCompletedEvents();
	}

	/** Shutdown: claim nothing more (events already claimed finish if the process lives long enough). */
	stop(): void {
		this.stopping = true;
		if (this.wake) clearTimeout(this.wake.timer);
		this.wake = null;
		for (const t of this.intervals) clearInterval(t);
	}

	private startPurgingCompletedEvents(): void {
		const run = () => {
			purgeCompletedEvents()
				.then((n) => {
					if (n > 0)
						log.info(
							"[timed-events] purged " +
								n +
								" completed timed events",
						);
				})
				.catch((e: unknown) => {
					reportError("0", "timed-events", e, { kind: "purge" });
				});
		};
		// a while after startup, then hourly
		this.intervals.push(
			setTimeout(run, 5 * 60 * 1000).unref(),
			setInterval(run, 60 * 60 * 1000).unref(),
		);
		if (metrics.metricsEnabled()) {
			const count = (): void => {
				countPendingEvents()
					.then((c) => metrics.setTimedEventsDb(c.pending, c.overdue))
					.catch((e: unknown) => {
						log.warn(
							"[timed-events] could not count pending events",
							{
								err: e,
							},
						);
					});
			};
			count();
			this.intervals.push(setInterval(count, 60 * 1000).unref());
		}
	}
}

async function nextPendingTime(): Promise<number | null> {
	// the partial index on (time) where completed = false; the literal (not a bound
	// parameter) lets SQLite match the index's WHERE clause
	const row = await eventsTable()
		.whereRaw("completed = false")
		.orderBy("time", "asc")
		.select("time")
		.first();
	return row ? Number(row.time) : null;
}

/**
 * Mark up to `limit` due events as started and return them. One statement; the outer
 * `completed = false` makes a second concurrent claimer (Postgres re-checks it after
 * waiting for the row lock) skip rows the first one took.
 */
async function claimDueEvents(
	now = Date.now(),
	limit = CLAIM_BATCH,
): Promise<DBEvent[]> {
	const rows = await eventsTable()
		.whereIn(
			"id",
			eventsTable()
				.select("id")
				.whereRaw("completed = false")
				.where("time", "<=", `${now}`)
				.orderBy("time", "asc")
				.limit(limit),
		)
		.whereRaw("completed = false")
		.update(
			{
				completed: true,
				status: "LOAD",
				started_at_time: `${now}`,
			},
			"*",
		);
	return rows.sort((a, b) => Number(a.time) - Number(b.time));
}

function eventErrorContext(event: TimedEvent): ErrorContext {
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
const PURGE_COMPLETED_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const PURGE_BATCH_SIZE = 5000;
async function purgeCompletedEvents(now = Date.now()): Promise<number> {
	const cutoff = `${now - PURGE_COMPLETED_AFTER_MS}`;
	let total = 0;
	for (;;) {
		const deleted: number = await eventsTable()
			.whereIn(
				"id",
				eventsTable()
					.select("id")
					.where({ completed: true })
					.where("time", "<", cutoff)
					.limit(PURGE_BATCH_SIZE),
			)
			.del();
		total += deleted;
		if (deleted < PURGE_BATCH_SIZE) return total;
		await new Promise((r) => setTimeout(r, 100)); // let other queries in between batches
	}
}

/** Uncompleted events in the table (every process's), and those more than 5 minutes overdue. */
async function countPendingEvents(
	now = Date.now(),
): Promise<{ pending: number; overdue: number }> {
	// both use the partial index on (time) where completed = false
	const [p] = await eventsTable()
		.whereRaw("completed = false")
		.count({ n: "*" });
	const [o] = await eventsTable()
		.whereRaw("completed = false")
		.where("time", "<", `${now - 5 * 60 * 1000}`)
		.count({ n: "*" });
	return {
		pending: Number((p as { n: unknown }).n),
		overdue: Number((o as { n: unknown }).n),
	};
}
