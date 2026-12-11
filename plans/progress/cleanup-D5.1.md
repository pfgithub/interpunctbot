# Cleanup D5.1: servers removed while the bot couldn't see it; the edge's identify throttler

Branch `claude/cleanup-D5.1`, cut from `main` at `5f98c22`. Area: `src/transport/guilds.ts`, `src/guildDeletion.ts`, `src/bot/main.ts`, `src/edge/gateway.ts`, plus a config switch (`src/config.ts`, `nix/module.nix`), one metric and the test harness. Nothing in `src/bot/features`.

## For the owner: what the first production run will do

**In short:** at the first start after this deploys, each bot process finds every server that still has stored data but no longer has the bot. It schedules a deletion for each one. That is likely every server the bot was ever removed from before deletion existed (F2). About an hour later, process 0 starts deleting them, one server a second, and only after Discord confirms the bot isn't in that server. Nothing is deleted before that check.

**How many.** Roughly: the rows in `guilds`, plus servers that only have rows in the legacy `channels`/`channeloptions` tables, minus the servers the bot is in now. In metrics, that is about `interpunct_db_rows{table="guilds"}` minus `sum(interpunct_edge_guilds)` (per shard). For a closer number before deploying, run this against production. It counts the stored server ids without a pending deletion; subtract the servers the bot is in (a dry run, below, gives the exact number):

```sql
select count(*) from (
  select id from guilds union select "guildID" from channels union select "guildID" from channeloptions
) s where id ~ '^[1-9][0-9]{15,19}$' and id not in (select guild_id from guild_deletions);
-- minus the servers the bot is in (≈ sum(interpunct_edge_guilds))
```

**How fast.**

1. **Finding them: a minute or two.** Each process reads the stored ids 500 per query and pauses 1 s between queries. Inserts go into `guild_deletions` in the same batches. At 50,000 rows, that is about 100 queries and 100 s per process.
2. **Deleting them: one server a second.** Each row is due 10 minutes after it was scheduled. A run that schedules more than 100 servers sets no timers. Process 0's hourly sweep picks the rows up instead, so deletions start about an hour after the deploy. Each server costs one REST `GET /guilds/:id`, which returns a 403 for a server the bot left, plus one delete transaction. That is 3,600 servers an hour; 20,000 servers take about 5½ hours.

    The pace is set by Discord's invalid-request limit: 10,000 failed requests (401/403/429) in 10 minutes gets the IP banned for an hour. One check a second uses 600 of those 10,000. While a sweep is still running, the next hourly one is skipped.

3. **Later runs: almost nothing.** Normally a few servers removed during a deploy. A run that schedules 100 servers or fewer sets their timers, so they are checked 10 minutes later, as a GUILD_DELETE is.

**What you'd see.**

- **Logs:** one line per server, `[guild] not in READY, data deletion scheduled guild=<id>`. Then one line per process, `[guild] reconciled stored servers with READY shards=<n> mode=on scheduled=<N> ms=<t>`. From the sweep, one `[guild] deleted data guild=<id>` a second.
- **Metrics:** `interpunct_guild_reconciled_total{result="scheduled"}` jumps by N. `interpunct_guild_deletions_pending` jumps by N, then falls by about 3,600 an hour. `interpunct_guild_data_deletions_total{result="deleted"}` and `interpunct_retention_deleted_total{data="guild_data"}` rise at the same pace. `interpunct_db_rows{table="guilds"}` falls. The REST metrics show a steady 403 on `GET /guilds/:guild_id`.
- **Warning sign:** `result="still_member"` should stay near 0. A rising count means the reconciliation scheduled servers the bot is in (the REST check then keeps their data).
- **If a check fails:** a Discord outage counts `result="retry"` and is tried again an hour later. Nothing is deleted.

**The switch.** Config `reconcileRemovedGuilds` (NixOS: `services.interpunct.reconcileRemovedGuilds`):

- `"on"`: the default.
- `"dry-run"`: logs `[guild] not in READY, would schedule data deletion (dry run) guild=<id>` and counts `result="dry_run"`, but writes nothing.
- `"off"`.
- Any other value means `"dry-run"`, with a warning.

The default is on, which I think is safe: the REST check, the delay, cancel-on-rejoin and the pacing all apply. Still, this carries out the privacy policy for years of old data in one go, and the deletion can't be undone (backups expire within 60 days). **Recommendation:** deploy once with `reconcileRemovedGuilds = "dry-run"`, check the count in the summary lines, then switch to `"on"`. To stop a run in progress, set `"off"` and restart. Already scheduled rows stay in `guild_deletions`; `delete from guild_deletions` drops them all, including genuine pending removals.

**Privacy page wording.** `/privacy` says data is deleted "about 10 minutes later". That is still true for a removal the bot sees, and for a few removals during a deploy (10 minutes after the restart). It is not true for the first run's backlog, which takes hours. I didn't change the page: it is user-facing text in `src/bot/features/help`, which is D5.2's area. Owner's call whether to say "within a day".

## 1. The privacy bug

### a. Re-identify gaps (`82c4484`)

Pinned first (`31c912b`): a `KNOWN BUG:` unit test in `tests/unit/guild-state.test.ts` and a scenario in `data-deletion.test.ts`. For the scenario, the fake gets `botRemovedDuringGap`: the guild is removed without an event, then every gateway connection drops. The fake can't resume, so the shards identify afresh.

The fix is in `GuildState`'s READY handler. A guild the shard had that the new READY doesn't list now fires `events.left`, after the shard's state is rebuilt. That is the GUILD_DELETE path: `Database.forget`, then `scheduleGuildDeletion` with the 10-minute delay, the REST check and cancel-on-rejoin. READY lists unavailable guilds too, so an outage is never a removal. Tests cover:

- an unavailable guild across a gap;
- the GUILD_CREATEs after READY, which are not joins;
- another shard's guilds, which are left alone.

### b. Startup reconciliation (`a5379ff`)

The work is in `reconcileGuildDeletions` and `guildReconciler` (`src/guildDeletion.ts`), wired in `main.ts` on `gateway.on("shardReady")`.

- **When.** Once per shard, after that shard's first READY. `shardReady` only follows a READY in this process, and `GuildState` has applied READY by then. A shard whose READY never comes is never reconciled; the other shards of the process still are. Shards that become ready while a run is going are done together in the next run. This is per shard rather than per process: per process would wait forever on a shard without READY, and skip the rest.
- **What.** It reads server ids from the tables `deleteAllData` clears by server id:
    - `guilds.id`;
    - the legacy `channels.guildID` and `channeloptions.guildID`.

    It keeps the ids that pass all of these checks:
    - the id is a snowflake;
    - it falls on one of the shards being reconciled: `(id >> 22) % shardCount`, with the edge's shard count from the hello;
    - it is not in `GuildState`, which holds READY's guilds, unavailable ones included, plus joins since;
    - it has no `guild_deletions` row. Those rows are left alone, so an earlier removal's time isn't reset.

    For the rest it inserts rows with the usual delay, ignoring conflicts.

- **Not scanned:**
    - `panels`: its `owner_id` is also a user id. A user id would fail the REST check as an "Unknown Guild", and `deleteAllData` would then delete that user's personal panels.
    - `timed_events_at2` and `error_reports`: they age out.
- **Never a present or unavailable server.** It checks `GuildState` before reading `guild_deletions`, and again right before the insert. A join that lands during the insert gets `cancelGuildDeletion` after it, because the join's own cancel may have run before the row existed. If something still slips through, the REST check at processing time finds the bot in the server, counts `still_member` and deletes nothing.
- **Two processes.** Each process schedules for its own shards, because only it has their READY. The shards are disjoint, and inserts ignore an existing row, so the processes can't conflict. Who checks a row:
    - after a small run, the process that scheduled it (its timer, as with a GUILD_DELETE);
    - after a big run, process 0's sweep.

    Either way, the claim is a compare-and-set on `delete_after`, so a row is processed once.

- **Idempotent.** A second start finds the rows pending or the data gone.
- **Batched and paced.** It reads 500 ids per query, pauses 1 s between queries, and makes one multi-row insert per page.

Sweep changes, needed for the first run:

- due rows are processed one a second;
- an hourly sweep is skipped while the previous one runs;
- the startup sweep sets timers for at most 100 rows that aren't due yet. A restart of process 0 within 10 minutes of a big run would otherwise set thousands of timers that fire together, unpaced.

Tests:

- `data-deletion.test.ts`: the restart pin, now "a removal while the bot is down is found at startup and deleted".
- `data-deletion-reconcile.test.ts` (new), with 2 shards and 2 bot processes:
    - each process reconciles its own shard once;
    - a legacy-only server;
    - a pending row keeps its time;
    - ids that aren't snowflakes (`0`, `not-an-id`) are skipped;
    - deletion after the REST check;
    - present and unavailable servers are never scheduled, and a second start schedules 0;
    - a rejoin within the delay cancels;
    - a shard whose READY is withheld isn't reconciled while the other shard is, and is reconciled after its READY;
    - a dry run over 1,200 ids (three pages) logs each id once and writes nothing.

Harness additions:

- `useBot({ config })`;
- `restart(whileStopped, { ready: false })`;
- the fake's `withholdReady`;
- an outage guild (`guildOutage`) gets no GUILD_CREATE in a new session (`FakeGuild.unavailable`).

All of these pass on SQLite and on Postgres 16.

### c. Rejoin within the delay

This still cancels. Rows scheduled by the reconciliation are ordinary `guild_deletions` rows: the join's `cancelGuildDeletion` clears the timer and deletes the row. Tested in both files.

### Choices made conservatively

- An unknown config value means dry run, not on or off.
- `panels` is not scanned (see above).
- A reconciliation that fails, for example with the database down, logs `[guild] reconciliation failed` and is not retried until the next start. The shard stays marked as done. The next start finds the same servers, so nothing is lost but time.
- A run that schedules more than 100 servers arms no timers at all, rather than arming the first 100.

## 2. The edge's identify throttler (`1dfe96f`, `0d4099e`)

The closure became the exported `sharedIdentifyThrottler()` (no behaviour change), so it could be tested with a stand-in manager. It was pinned as a `KNOWN BUG`: after one failed `fetchGatewayInformation`, every later call returned the same rejection without asking Discord again. The fix is the same as `getShardCount`'s: a rejected promise is dropped if it is still the cached one. The test now checks that it asks again, then shares the answer.

## Checks

All run in this container: Node 22 and Postgres 16, started locally. CI runs Postgres 17.

| check                                                  | on                                   | result                                                   |
| ------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------- |
| `npm test` (SQLite)                                    | `0d4099e` (HEAD before this report)  | 127 files, 1210 passed, 1 skipped                        |
| `TEST_PG_URL=… npm test` (Postgres)                    | `0d4099e`                            | 126 files passed, 1 skipped; 1211 passed, 1 skipped      |
| `npm test` (SQLite)                                    | `82c4484` (the GuildState fix alone) | 126 files, 1203 passed, 1 skipped                        |
| the data-deletion files and the edge test              | each commit that touches them        | pass (the three data-deletion files on Postgres as well) |
| `npm run lint`, `npm run knip`, `npm run format:check` | each commit                          | clean                                                    |
| `nix flake check --no-build`, `nix fmt` (no changes)   | the NixOS option (`a5379ff`)         | pass                                                     |

The pin commits (`31c912b`, `1dfe96f`) and `a5379ff` weren't run through the whole suite on their own; they only add tests or touch code that the files above cover. One flake found along the way was fixed before the commit. The rejoin test raced a 5 s scaled delay on a busy machine; it now holds Discord's answer and rejoins as soon as the deletion is scheduled.

## Follow-ups

- The `/privacy` wording (above). Owner.
- `interpunct_guild_reconciled_total` and the paced sweep could get an alert rule, such as `still_member` rising, in `nix/monitoring.nix`. Not added: no rule exists yet for the deletion counters either.
