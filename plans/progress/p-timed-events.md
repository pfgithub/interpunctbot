# Progress: durable timed events

_2026-12-10._ Plan section: "Next up → Durable timed events" in `plans/modernization.md`.

## What changed

`src/fancy/lib/TimedEventsAt2.ts`, rewritten:

- **Queue.** Due in < 60 s: a `setTimeout` (lost on restart, as before). Otherwise one INSERT and nothing else; if this process runs the scheduler and the new event is earlier than its next wake-up, the timer is re-armed. The old `updateNextEvent` query (with a `whereIn` of every guild on the shard) is gone, and so is the module's use of discord.js (`client.guilds.cache`, `client.shard`).
- **Scheduler.** `initializeTimedEvents({scheduler})`; `bot.ts` enables it on shard 0 only (it also runs the purge and the pending gauge, as before). It sleeps until the next known due time, at most 30 s (`POLL_MS`), so events other shards insert (always ≥ 60 s ahead) are seen before they are due and fire on time. A tick:
    1. claims a batch: `UPDATE timed_events_at2 SET completed = true, status = 'LOAD', started_at_time = now WHERE id IN (SELECT id … WHERE completed = false AND time <= now ORDER BY time LIMIT 500) AND completed = false RETURNING *` (same SQL on Postgres and SQLite; the outer `completed = false` makes a concurrent claimer skip rows, since Postgres rechecks it after the row lock),
    2. runs it 10 at a time (discord.js queues per rate-limit bucket on top),
    3. deletes the rows that worked or failed in an expected way (one `DELETE … WHERE id IN`), marks the others `ERROR` (one `UPDATE`), they stay for the 7-day purge,
    4. repeats while batches are full, then reads `min(time)` of pending rows and sleeps.
       At-most-once as before: a process that dies after a claim doesn't retry those rows (they stay `LOAD` until the purge). On SIGTERM the scheduler stops claiming (`stopTimedEvents()` in the shutdown handler).
- **Cancellation.** `cancelAllEventsForSearch` marks pending rows `CANCELED` (the claim skips them) and clears in-memory timers for that search string. The ever-growing `canceled_events` Set is gone; in-memory timers live in a `Map<search, Set<Timeout>>` whose entries are removed when they fire or are canceled.
- **Backlog after downtime.** Overdue events run at startup, oldest first, in the same batches. Autodeletes of any age still run (Discord deletes old messages one at a time). Reminders still go out; one more than 5 minutes late ends with `-# Sent late: this reminder was due <t:…:R>, while the bot was offline.` (skipped if it would pass 2,000 characters).
- **All guilds.** The scheduler runs events for every guild, not only those in its shard's cache. Rows for servers the bot left are deleted by the guild-data deletion (session 4); for leftovers, `50001` Missing Access, `50007` DMs closed and `10013` Unknown User are now expected results (`EXPECTED_DISCORD_CODES`), not error reports.
- **Metrics.** Unchanged names. `queued_total{store="db"}` now counts everything ≥ 60 s (expect it to dominate), `memory_pending` drops when an in-memory event is canceled (before, only when its timer fired), `lag_seconds{store="db"}` is now measured for every stored event, `finished_total` as before. The "memory" help text says 60 s.
- **Index.** No new migration: `idx_timed_events_at2_pending (time) WHERE completed = false` serves the claim's subquery, the next-time lookup and the gauge. The literal `completed = false` (not a bound parameter) is needed for SQLite to use a partial index. Checked with EXPLAIN on Postgres 16 (1 M rows, 30 k pending): nothing due 0.03 ms (nested loop on the primary key, outer side never executed); a full 500-row batch ~7 ms (hash semi join over the pending part of the partial index). SQLite: covering-index search on the partial index.

Cost per event: per stored event one INSERT; per batch of up to 500 due events one claim + one DELETE (+ one UPDATE if any failed) + one `min(time)`; plus one claim and one `min(time)` per 30 s when idle. The table holds pending events, errors and cancellations for 7 days.

`tests/harness/bot.ts`: `bot.restart(whileStopped?)` stops the bot with SIGTERM and starts a new process against the same database and config (fake Discord and edge keep running); `waitForOutput(re, timeout, from)`.

## Tests (`tests/scenarios/timed-events.test.ts`, timers 60× faster)

- under 60 s in memory only, ≥ 60 s stored;
- a 1-day autodelete and a 1-day `ip!remindme` survive a restart: the autodelete is made due while the bot is down (runs at startup), the reminder after the new process started (found by its poll); both rows deleted after running. `Date.now()` isn't scaled, so "a day passes" is done by moving the stored `time`;
- a reminder due an hour before the restart gets the "Sent late" line;
- cancel before due (pin): row `CANCELED`, never runs after it becomes due;
- a burst of 1,000 due events (one multi-row INSERT): all run, in 3 claim statements (500 + 500 + empty), 1,000 REST deletes, no rows left, no error reports. The scheduler logs `[TEat2] ran N due timed events, M claims` (info when N ≥ 500, debug otherwise).
- `slash-commands`: the `/remindme` memory/DB tests now use 50 s / 11 days with the new threshold.

Runs: full suite green on SQLite (343 tests) and with `TEST_EDGE=1` for the touched files; on Postgres 16 locally (`TEST_PG_URL`) all timed-event, autodelete and slash-command tests pass; the full Postgres run had one load flake in `tickets.test.ts` autoclose (passes alone, doesn't touch timed events). `npm run lint` clean.

## Left / notes

- Deploy: nothing to do by hand; no migration. Expect a short burst of DB events right after the first deploy only if events were overdue. Pending in-memory events of the running old code (< 10 days) are lost at that deploy, one last time.
- Multiple schedulers are safe (the claim is atomic) but not needed; if per-shard ownership is ever wanted, add a stored `shard` column (plan).
- The claim is at-most-once by design; at-least-once would need a lease (claim → `LOAD` with a timeout, rerun stale `LOAD` rows) and idempotent events (deletes are, DMs aren't).

## Follow-ups (2026-12-10)

### Merged error reports (69a529e)

Different failures sharing a message and top stack frame landed in one `error_reports` row (e.g. "close ticket" and "handle reactions", labelled with whichever came last). The fingerprint is now `sha256(source, context.route, context.kind, message, top frame)` (`errorFingerprint` in `src/fancy/lib/report_error.ts`); ids and the shown error code stay out of it. No migration: existing rows keep their old fingerprints, nothing new matches them, so new reports start fresh rows and the old merged rows stop growing and are purged 30 days after they were last seen. Test: `tests/unit/error-fingerprint.test.ts` (two routes with the same message and location give two fingerprints; ids/install path don't change it).

### Autodelete without Manage Messages (d8ab7bb)

- `50013` Missing Permissions is now an expected timed-event result (no error report; `interpunct_timed_events_finished_total{result="expected_error"}`), like `50001` before.
- `src/autodeletePause.ts`: before queueing a delete, the bot checks its own permissions in the channel from the cache (Manage Messages + View Channel; its own messages need none; unknown counts as allowed). Per rule + channel, in memory: denied matches are still queued until there have been 5 denials in a row spanning at least 5 minutes with no allowed match in between (the window is a timer, so `timerScale` tests can cover it); then the rule pauses in that channel: `paused_channels` on the rule in the guild's `autodelete` setting, its pending deletes in that channel are canceled (memory and DB), and later matches there make no REST call. The first match where the bot has the permission again resumes it (and queues that delete). No DMs. `autodelete list` (text and slash) shows "⏸ Paused in #channel: inter·punct needs the Manage Messages permission there. It resumes by itself with the next matching message once it has it." The `/help/autodelete` page says the same.
- Why the check sits on the queueing side: the settings cache is per process and the guild's messages are handled in one process, so the pause is written and read there; the timed-event scheduler (another process for DB events) only sees expected failures. Phase 6 keeps roles/permissions in its minimal cache, so the check stays cheap; it uses `Info.myChannelPerms` today.
- Metric: `interpunct_autodelete_permission_total{state=denied|skipped|paused|resumed}`.
- Tests: `tests/scenarios/autodelete-permissions.test.ts` (timers 60×): 5 tries fail with 403 and aren't reported, after the window the next denial pauses, then no REST calls, the list shows the pause, and it resumes with a 204 delete once the permission is back. A short blip pauses nothing. Pausing cancels the channel's 5 pending 10-minute deletes. `autodelete.test.ts`: the old "reported once with a count" test now expects no report.
- Not covered: if the cache says allowed but Discord refuses (a stale cache), deletes keep failing as expected results without pausing.
