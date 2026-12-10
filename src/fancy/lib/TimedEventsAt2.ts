import { tryParse } from "../../Database";
import client from "../../../bot";
import { globalKnex } from "../../db";
import type { Knex } from "knex";
import { callEventInternal, EventContent } from "./event_eval";
import { ErrorContext, isExpectedDiscordError, reportError } from "./report_error";
import { log } from "../../log";
import * as metrics from "../../metrics";

/*
notes:
- we only get one try. if we call the event and the message doesn't go out, too bad.

ok so:
- currently TimedEvents are per-shard
- we could switch them to per-guild
*/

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

// *!WARNING: this leaks memory and only recovers it on process restart
// hopefully not too many events will be canceled
const canceled_events = new Set<string>();

let next_event_timeout: {njst: NodeJS.Timeout, time: number} | null = null;

export async function cancelAllEventsForSearch(search: string): Promise<void> {
    // console.log("canceled:", search);
    canceled_events.add(search);
    await ourk().where({
        completed: false,
        search: search,
    }).update({
        completed: true,

        status: "CANCELED",
        completed_at_time: `${Date.now()}`,
    });
}

//! always queue events for a guild that your shard is on. never queue events for a different guild.
export async function queueEvent(event: TimedEvent, from_now_ms: number): Promise<void> {
    if(from_now_ms < (10 * 24 * 60 * 60 * 1000)) { // 10d // TODO: reduce this number back to 10min or less by fixing the perfirnance issue with the database
        const at = Date.now() + from_now_ms;
        metrics.timedEventQueued("memory");
        setTimeout(() => {
            metrics.timedEventMemoryDone();
            if(!canceled_events.has(event.search)) metrics.timedEventStarted("memory", at);
            callEvent(null, event);
        }, from_now_ms);
        return;
    }

    if(event.search.length > 100) throw new Error("search string too long"); // postgres counts codepoints
    // i think so this isn't quite right but it should never not error when it won't fit
    // *! consider hashing the search string to remove the 100 character limit.

    /*
		t.increments("id")
			.notNull()
			.primary();
        t.string("for_guild").notNull();
		t.bigInteger("time").notNull();
		t.json("event").notNull();
		t.boolean("completed").notNull();
    */
    const next_event_time = Date.now() + from_now_ms;
    const insert_data: Omit<DBEvent, "id"> = {
        for_guild: event.for_guild,
        time: `${(next_event_time)}`,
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
    // for some reason, insert_res.length !== 1 on production (postgres) but it is in sqlite
    // if(insert_res.length !== 1) throw new Error("res length wrong?");
    // db_cache.add({
    //     ...insert_data,
    //     id: insert_res[0],
    // });
    queueUpdateNextEvent(event.for_guild, next_event_time);
}


let should_update_next_event_after: number | null = null;
let currently_updating_next_event = false;

function queueUpdateNextEvent(guild_id: string, nxtvt: number): void {
    if(currently_updating_next_event) {
       // console.log("requeue canceled for timeout");
        should_update_next_event_after = Math.min(nxtvt, should_update_next_event_after ?? Infinity);
    }else{
        currently_updating_next_event = true;
        // console.log("start update next event");
        updateNextEvent(nxtvt).catch(e => {
            reportError(guild_id, "TEat2", e, {route: "updateNextEvent"});
        }).finally(() => {
            // console.log("done update next event");
            currently_updating_next_event = false;
            if(should_update_next_event_after != null) {
                const snea = should_update_next_event_after;
                should_update_next_event_after = null;
                // console.log("auto requeue");
                updateNextEvent(snea).catch(e => {
                    reportError(guild_id, "TEat2", e, {route: "updateNextEvent"});
                });
            }
        });
    }
}

// async function cancelEventBySearch(search: string)
// : cancels all events that equal the search string

// do a db fetch and update known_next_event
async function updateNextEvent(nxtvt: number): Promise<void> {
    // console.log("[TEat2] nextev update", nxtvt);
    if(next_event_timeout != null && nxtvt !== -1 && nxtvt > next_event_timeout.time) {
        return;
    }

    const all_guilds = [...client.guilds.cache.values()].map(g => g.id); // can't use .keys for some reason

    // this is a pretty big 'whereIn' list. should never be more than 2000 items though.
    // especially for a .limit(1) query, wow
    const next_event = await ourk().where({
        'completed': false,
    }).whereIn("for_guild", [...all_guilds]).orderBy('time', "asc").select("*").first();
    
    if(next_event == null) return;
    
    const event_time = +next_event.time;
    const ms_until_event = event_time - Date.now();

    if(next_event_timeout != null) {
        clearTimeout(next_event_timeout.njst);
        next_event_timeout = null;
    }

    if(ms_until_event < 0) {
        // console.log("[TEat2] backlogged event");
        try {
            await markCompletedThenCallDBEvent(next_event);
        }catch {
            // ignored, as the old `finally { return }` did; the queue moves on
        }
        return queueUpdateNextEvent("0", -1);
    }
    if(ms_until_event > 2_000_000_000) { // near the 32 bit integer limit timeouts have
        next_event_timeout = {njst: setTimeout(() => {
            next_event_timeout = null;
            queueUpdateNextEvent(next_event.for_guild, event_time);
        }, 2_000_000_000), time: event_time};
        return;
    }

    next_event_timeout = {njst: setTimeout(() => {
        next_event_timeout = null;
        (async () => {
            await markCompletedThenCallDBEvent(next_event);
        })().catch(e => {
            // console.log("[TEat2] complete failure", e);
        }).finally(() => {
            queueUpdateNextEvent("0", -1);
        });
    }, ms_until_event), time: event_time};
    // tryParse<TimedEvent>()
}

export function initializeTimedEvents(): void {
    queueUpdateNextEvent("0", -1);
    startPurgingCompletedEvents();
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

let purge_started = false;
function startPurgingCompletedEvents(): void {
    // the table is shared by all shards; one of them is enough
    if(purge_started || (client.shard && !client.shard.ids.includes(0))) return;
    purge_started = true;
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
    const [p] = await ourk().where({completed: false}).count({n: "*"});
    const [o] = await ourk().where({completed: false}).where("time", "<", `${now - 5 * 60 * 1000}`).count({n: "*"});
    return {pending: Number((p as {n: unknown}).n), overdue: Number((o as {n: unknown}).n)};
}

// to start a timeout:
// - if longer than 2,147,483,647ms:
// let ms_remaining = …
// if(ms_remaining > 2,147,483,647) {
//    setTimeout(this again)
// }else{
//    setTimeout(do the event)
// }

async function markCompletedThenCallDBEvent(db_ev: DBEvent) {
    if(canceled_events.has(db_ev.search ?? "*NONE*")) return; // skip

    // mark the event completed (status=load)
    // I guess we could check here 'where status != canceled'
    // how do we check if the update succeeded?
    const update_count = await ourk().where({
        id: db_ev.id,
        completed: false,
    }).update({
        completed: true,

        status: "LOAD",
        started_at_time: `${Date.now()}`,
    });
    if(update_count === 0) {
        return; // did not update any event; maybe it was canceled
    }
    metrics.timedEventStarted("db", +db_ev.time);

    const ev_content = tryParse<EventContent>(db_ev.event, {
        kind: "corrupted",
    });

    // async start calling the event. *do not error*
    callEvent(db_ev.id, {for_guild: db_ev.for_guild, content: ev_content, search: db_ev.search ?? "*NONE*"});
}

function eventErrorContext(event: TimedEvent): ErrorContext {
    const c = event.content;
    // ids only: never the reminder text
    if(c.kind === "delete_message") return {kind: c.kind, channel_id: c.channel_id, message_id: c.message_id};
    if(c.kind === "send_pm") return {kind: c.kind, user_id: c.user_id};
    return {kind: c.kind};
}

function callEvent(ev_id: null | number, event: TimedEvent): void {
    if(canceled_events.has(event.search)) {
        // canceled; nvm
        return;
    }

    // TODO: note that the event is completed, for average event completion time stats
    // we can note as
    // - in_progress
    // - completed
    // - errored
    // note that we will never automatically retry any events
    callEventInternal(event).then(r => {
        metrics.timedEventFinished(event.content.kind, "ok");
        if(ev_id != null) ourk().where({
            id: ev_id,
        }).update({
            status: "SUCCESS",
            completed_at_time: `${Date.now()}`,
        }).catch(em => {
            // failed to mark event as an error event
            // funny
            // console.log('[TEat2] failed to mark event as a success.', em);
        });
    }).catch(e => {
        // console.log("[TEat2] callEventInternal error", e);
        // the target message/channel being gone already is expected, not an error
        const expected = isExpectedDiscordError(e);
        metrics.timedEventFinished(event.content.kind, expected ? "expected_error" : "error");
        if(!expected) reportError(event.for_guild, "TEat2", e, eventErrorContext(event));
        // oh reporterror can't give us the error id in a callback or something, unfortunate

        if(ev_id != null) ourk().where({
            id: ev_id,
        }).update({
            status: "ERROR",
            completed_at_time: `${Date.now()}`,
        }).catch(em => {
            // failed to mark event as an error event
            // funny
            // console.log('[TEat2] failed to mark event as an error. ironic.', em);
        });
    });
}

// 30, 15, 30, 30
