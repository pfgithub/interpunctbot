import { tryParse } from "../../Database";
import { globalKnex } from "../../db";
import type { Knex } from "knex";
import { callEventInternal, EventContent } from "./event_eval";
import { ErrorContext, isExpectedDiscordError, reportError } from "./report_error";
import { log } from "../../log";
import * as metrics from "../../metrics";

/*
Timed events: autodeletes, reminders.

- Due in less than MEMORY_THRESHOLD_MS: a setTimeout in the process that queued it. Lost on a
  restart (a few seconds of autodeletes, acceptable).
- Otherwise a row in `timed_events_at2`, which survives restarts. Queueing is one INSERT.

One scheduler (initializeTimedEvents({scheduler: true}), on shard 0 today) owns the whole
table: the events only make REST calls, which work from any shard. It sleeps until the next
known due time (at most POLL_MS, so rows other processes insert are seen in time), then claims
everything due in batches with one statement per batch
    UPDATE … SET completed = true, status = 'LOAD' WHERE id IN (SELECT id … due LIMIT n) RETURNING *
and runs each batch with bounded concurrency before claiming the next. Claim-then-run is
at-most-once: an event claimed by a process that dies before running it is not retried
(its row stays at status LOAD until the purge).

Finished rows: successes (and "already gone" Discord errors) are deleted right away, one
statement per batch; other errors keep their row (status ERROR) for the 7-day purge.
Cancellation (cancelAllEventsForSearch) marks pending rows CANCELED, so the claim skips them,
and clears matching in-memory timers.
*/

/** Events due sooner than this stay in memory only. */
const MEMORY_THRESHOLD_MS = 60 * 1000;
/** The scheduler checks the table at least this often (for rows other shards inserted). */
const POLL_MS = 30 * 1000;
const CLAIM_BATCH = 500;
/** Events of a batch run at once; discord.js queues requests per rate-limit bucket on top. */
const RUN_CONCURRENCY = 10;
/** A reminder this late (the bot was offline) says so. */
const LATE_NOTE_AFTER_MS = 5 * 60 * 1000;

const ourk = (): Knex.QueryBuilder<DBEvent, DBEvent[]> => globalKnex!<DBEvent, DBEvent[]>("timed_events_at2");

export interface TimedEvent extends TimedEventExclSearch {
    // search can be used to for instance:
    // - find all my upcoming remindme s to cancel a specific one
    // - find a delete request for a specified message and cancel it
    search: string;
}
export type TimedEventExclSearch = {
    for_guild: string,
    content: EventContent,
};

type DBEvent = {
    id: number,
    for_guild: string,
    time: `${number}`,
    event: string, // EventContent
    completed: boolean,

    created_time: null | `${string}`,
    started_at_time: null | `${string}`,
    completed_at_time: null | `${string}`,
    status: null | "NEW" | "LOAD" | "SUCCESS" | "ERROR" | "CANCELED" | "unsupported", // MAX LEN 10
    error_id: null | number,
    search: null | string, // MAX LEN 100
};

// ---- in-memory events (< MEMORY_THRESHOLD_MS) ----------------------------------------

/** Pending in-memory timers by search string; an entry is removed when it fires or is canceled. */
const memory_events = new Map<string, Map<NodeJS.Timeout, TimedEvent>>();

function queueMemoryEvent(event: TimedEvent, from_now_ms: number): void {
    const at = Date.now() + from_now_ms;
    metrics.timedEventQueued("memory");
    const timer = setTimeout(() => {
        forgetMemoryEvent(event.search, timer);
        metrics.timedEventStarted("memory", at);
        runEvent(event).catch(() => { /* runEvent reports its own errors */ });
    }, from_now_ms);
    let timers = memory_events.get(event.search);
    if(!timers) memory_events.set(event.search, timers = new Map());
    timers.set(timer, event);
}

function forgetMemoryEvent(search: string, timer: NodeJS.Timeout): void {
    const timers = memory_events.get(search);
    if(!timers?.delete(timer)) return;
    if(timers.size === 0) memory_events.delete(search);
    clearTimeout(timer);
    metrics.timedEventMemoryDone();
}

// ---- queue / cancel ------------------------------------------------------------------

export async function cancelAllEventsForSearch(search: string): Promise<void> {
    for(const timer of [...memory_events.get(search)?.keys() ?? []]) forgetMemoryEvent(search, timer);
    await ourk().where({
        completed: false,
        search: search,
    }).update({
        completed: true,

        status: "CANCELED",
        completed_at_time: `${Date.now()}`,
    });
}

/**
 * Cancel every pending autodelete (delete_message event) of a guild in one channel, in
 * memory and in the database. Returns how many were canceled.
 */
export async function cancelDeletesInChannel(guild_id: string, channel_id: string): Promise<number> {
    let n = 0;
    for(const [search, timers] of [...memory_events]) {
        for(const [timer, ev] of [...timers]) {
            if(ev.for_guild === guild_id && ev.content.kind === "delete_message" && ev.content.channel_id === channel_id) {
                forgetMemoryEvent(search, timer);
                n++;
            }
        }
    }
    // a guild's pending rows (index on for_guild); the channel is inside the JSON
    const rows = await ourk().where({for_guild: guild_id}).whereRaw("completed = false").select("id", "event");
    const ids = rows.filter(r => {
        const c = tryParse<EventContent>(r.event, {kind: "corrupted"});
        return c?.kind === "delete_message" && c.channel_id === channel_id;
    }).map(r => r.id);
    for(let i = 0; i < ids.length; i += 500) {
        n += await ourk().whereIn("id", ids.slice(i, i + 500)).whereRaw("completed = false").update({
            completed: true,
            status: "CANCELED",
            completed_at_time: `${Date.now()}`,
        });
    }
    return n;
}

export async function queueEvent(event: TimedEvent, from_now_ms: number): Promise<void> {
    if(from_now_ms < MEMORY_THRESHOLD_MS) {
        queueMemoryEvent(event, from_now_ms);
        return;
    }

    if(event.search.length > 100) throw new Error("search string too long"); // postgres counts codepoints
    // *! consider hashing the search string to remove the 100 character limit.

    const time = Date.now() + from_now_ms;
    const insert_data: Omit<DBEvent, "id"> = {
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
    await ourk().insert(insert_data);
    metrics.timedEventQueued("db");
    // the scheduler in this process wakes earlier if needed; one in another process sees
    // the row on its next poll (at most POLL_MS later, and the event is MEMORY_THRESHOLD_MS away)
    noteEventAt(time);
}

// ---- the scheduler -------------------------------------------------------------------

let scheduler_enabled = false;
let stopping = false;
let wake: {timer: NodeJS.Timeout, at: number} | null = null;
let ticking = false;
/** The earliest event time queued while a tick was running. */
let noted_during_tick: number | null = null;

function noteEventAt(time: number): void {
    if(!scheduler_enabled || stopping) return;
    if(ticking) {
        noted_during_tick = Math.min(time, noted_during_tick ?? Infinity);
        return;
    }
    armAt(time);
}

/** Wake at `at` unless already waking earlier. */
function armAt(at: number): void {
    if(wake && wake.at <= at) return;
    if(wake) clearTimeout(wake.timer);
    const ms = Math.max(0, at - Date.now());
    wake = {at, timer: setTimeout(() => {
        wake = null;
        tick();
    }, ms)};
}

function tick(): void {
    if(ticking || stopping) return;
    ticking = true;
    if(wake) {
        clearTimeout(wake.timer);
        wake = null;
    }
    let next: number = Date.now() + POLL_MS;
    (async () => {
        await runDueEvents();
        const first = await nextPendingTime();
        if(first != null) next = Math.min(next, first);
    })().catch(e => {
        reportError("0", "TEat2", e, {kind: "scheduler"});
    }).finally(() => {
        ticking = false;
        if(stopping) return;
        if(noted_during_tick != null) next = Math.min(next, noted_during_tick);
        noted_during_tick = null;
        armAt(next);
    });
}

async function nextPendingTime(): Promise<number | null> {
    // the partial index on (time) where completed = false; the literal (not a bound
    // parameter) lets SQLite match the index's WHERE clause
    const row = await ourk().whereRaw("completed = false").orderBy("time", "asc").select("time").first();
    return row ? Number(row.time) : null;
}

/**
 * Mark up to `limit` due events as started and return them. One statement; the outer
 * `completed = false` makes a second concurrent claimer (Postgres re-checks it after
 * waiting for the row lock) skip rows the first one took.
 */
async function claimDueEvents(now = Date.now(), limit = CLAIM_BATCH): Promise<DBEvent[]> {
    const rows = await ourk()
        .whereIn("id", ourk().select("id").whereRaw("completed = false").where("time", "<=", `${now}`).orderBy("time", "asc").limit(limit))
        .whereRaw("completed = false")
        .update({
            completed: true,
            status: "LOAD",
            started_at_time: `${now}`,
        }, "*");
    return rows.sort((a, b) => Number(a.time) - Number(b.time));
}

/** Claim and run everything that is due, a batch at a time. Returns how many ran. */
async function runDueEvents(): Promise<number> {
    let total = 0;
    let claims = 0;
    while(!stopping) {
        const batch = await claimDueEvents();
        claims++;
        if(batch.length === 0) break;
        total += batch.length;
        await runBatch(batch);
        if(batch.length < CLAIM_BATCH) break;
    }
    if(total >= CLAIM_BATCH) log.info(`[TEat2] ran ${total} due timed events, ${claims} claims`);
    else if(total > 0) log.debug(`[TEat2] ran ${total} due timed events, ${claims} claims`);
    return total;
}

async function runBatch(batch: DBEvent[]): Promise<void> {
    const done: number[] = [];
    const failed: number[] = [];
    let i = 0;
    const worker = async () => {
        while(i < batch.length) {
            const row = batch[i++];
            const time = Number(row.time);
            metrics.timedEventStarted("db", time);
            let content = tryParse<EventContent>(row.event, {kind: "corrupted"});
            if(content == null || typeof content !== "object") content = {kind: "corrupted"};
            content = withLateNote(content, time);
            const ok = await runEvent({for_guild: String(row.for_guild), content, search: row.search ?? ""});
            (ok ? done : failed).push(row.id);
        }
    };
    await Promise.all(Array.from({length: Math.min(RUN_CONCURRENCY, batch.length)}, worker));
    if(done.length > 0) await ourk().whereIn("id", done).del();
    if(failed.length > 0) await ourk().whereIn("id", failed).update({
        status: "ERROR",
        completed_at_time: `${Date.now()}`,
    });
}

/** A reminder that is very late (the bot was offline when it was due) says so. */
function withLateNote(content: EventContent, time: number): EventContent {
    if(content.kind !== "send_pm" || Date.now() - time < LATE_NOTE_AFTER_MS) return content;
    const message = content.message + `\n-# Sent late: this reminder was due <t:${Math.floor(time / 1000)}:R>, while the bot was offline.`;
    if(message.length > 2000) return content;
    return {...content, message};
}

function eventErrorContext(event: TimedEvent): ErrorContext {
    const c = event.content;
    // ids only: never the reminder text
    if(c.kind === "delete_message") return {kind: c.kind, channel_id: c.channel_id, message_id: c.message_id};
    if(c.kind === "send_pm") return {kind: c.kind, user_id: c.user_id};
    return {kind: c.kind};
}

/** Run one event; never throws. True if it worked or failed in an expected way (target already gone). */
async function runEvent(event: TimedEvent): Promise<boolean> {
    try {
        await callEventInternal(event);
        metrics.timedEventFinished(event.content.kind, "ok");
        return true;
    }catch(e) {
        // the target message/channel being gone already is expected, not an error
        const expected = isExpectedDiscordError(e);
        metrics.timedEventFinished(event.content.kind, expected ? "expected_error" : "error");
        if(!expected) reportError(event.for_guild, "TEat2", e, eventErrorContext(event));
        return expected;
    }
}

/**
 * Start the scheduler (`scheduler: true`, one process only) with the hourly purge and the
 * pending-events gauge. Other processes only queue events.
 */
export function initializeTimedEvents(opts: {scheduler: boolean}): void {
    if(!opts.scheduler || scheduler_enabled) return;
    scheduler_enabled = true;
    tick(); // overdue events from before a restart run right away, in batches
    startPurgingCompletedEvents();
}

/** Shutdown: claim nothing more (events already claimed finish if the process lives long enough). */
export function stopTimedEvents(): void {
    stopping = true;
    if(wake) clearTimeout(wake.timer);
    wake = null;
}

// Completed rows are only kept for diagnostics; without a purge the table grows forever
// (one row per autodelete). Delete completed events whose time is
// more than a week ago, in batches so a large backlog doesn't hold a long lock.
export const PURGE_COMPLETED_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const PURGE_BATCH_SIZE = 5000;
export async function purgeCompletedEvents(now = Date.now()): Promise<number> {
    const cutoff = `${now - PURGE_COMPLETED_AFTER_MS}`;
    let total = 0;
    for(;;) {
        const deleted: number = await ourk().whereIn("id",
            ourk().select("id").where({completed: true}).where("time", "<", cutoff).limit(PURGE_BATCH_SIZE),
        ).del();
        total += deleted;
        if(deleted < PURGE_BATCH_SIZE) return total;
        await new Promise(r => setTimeout(r, 100)); // let other queries in between batches
    }
}

function startPurgingCompletedEvents(): void {
    const run = () => {
        purgeCompletedEvents().then(n => {
            if(n > 0) log.info("[TEat2] purged "+n+" completed timed events");
        }).catch(e => {
            reportError("0", "TEat2", e, {kind: "purge"});
        });
    };
    setTimeout(run, 5 * 60 * 1000); // a while after startup, then hourly
    setInterval(run, 60 * 60 * 1000);
    if(metrics.metricsEnabled()) {
        const count = (): void => {
            countPendingEvents().then(c => metrics.setTimedEventsDb(c.pending, c.overdue)).catch(e => {
                log.warn("[TEat2] could not count pending events", {err: e});
            });
        };
        count();
        setInterval(count, 60 * 1000).unref();
    }
}

/** Uncompleted events in the table (all shards), and those more than 5 minutes overdue. */
export async function countPendingEvents(now = Date.now()): Promise<{pending: number, overdue: number}> {
    // both use the partial index on (time) where completed = false
    const [p] = await ourk().whereRaw("completed = false").count({n: "*"});
    const [o] = await ourk().whereRaw("completed = false").where("time", "<", `${now - 5 * 60 * 1000}`).count({n: "*"});
    return {pending: Number((p as {n: unknown}).n), overdue: Number((o as {n: unknown}).n)};
}
