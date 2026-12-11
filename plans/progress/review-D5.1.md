# Review D5.1: servers removed while the bot couldn't see it; the edge's identify throttler

Reviewer: an independent session. Branch reviewed: `claude/cleanup-D5.1` at `af8c495`. That is the 5 D5.1 commits and the report on `main` `5f98c22`, then the worker's merge of `origin/main` (D5.2, `b2e4312`) and a comment rewrap. This branch, `claude/cleanup-D5.1-review`, is `af8c495` plus this file.

## Verdict: BETTER than main

Both privacy holes are closed. Each new deletion path needs two independent signals before anything is deleted:

1. the guild is absent from a READY the process received for that guild's shard;
2. after the 10-minute delay, Discord's REST answer is 50001 or 10004 for `GET /guilds/:id`.

Every other answer keeps the data. I found no way for either path to schedule a guild the bot is still in and then delete it. The throttler fix is correct and was pinned first. Every new test fails without the fix. The worker's merge of D5.2 is clean.

## Must-fix

None.

## 1. Fix a: a guild missing from a fresh READY (`src/transport/guilds.ts`)

**Against Discord's docs.** The gateway-events page says READY's `guilds` are "Guilds the user is in. When sharding is used they are filtered to that shard". It lists them as Unavailable Guild objects, so an outage guild is still listed. After a successful resume, the gateway "will send the missed events in order, finishing with a Resumed event"; it sends no READY. So a resume replays any GUILD_DELETE, and only a fresh session reaches this code. The handler compares only guilds with `g.shard === shardId`, against that shard's own READY.

**Edge cases, each checked for a `left` on a guild the bot is still in:**

- **READY on another shard.** It only touches that shard's guilds. A unit test covers this (`a fresh READY on one shard leaves the other shard's guilds alone`).
- **Reshard, or the edge restarting with a different `totalShards`.** This can't happen inside one bot process:
    - the shard count comes from the edge's hello, once per connection (`EdgeGateway.connect`);
    - the edge caches it for its own lifetime (`getShardCount`);
    - the bot process exits when the edge's socket closes;
    - the edge closes a departed bot's shards.

    A new count always comes with a new process and an empty `GuildState`, so no shard has old guilds to compare.

- **A GUILD_CREATE that raced the READY.** Events of one shard reach the bot in order through one socket. Take a guild that joined in the old session and is absent from a new READY because Discord's snapshot predates the join. It gets `left`, then its GUILD_CREATE in the new session is a join (it was forgotten). `cancelGuildDeletion` runs behind the schedule in the same per-guild queue and deletes the row. The REST check would also keep the data.
- **A READY the edge rewrites.** The edge doesn't rewrite it: `gateway.ts` relays dispatches unchanged.

**The backstop is a positive check.** `isBotInGuild` (`src/bot/main.ts`) returns false only for Discord codes 50001 (Missing Access) and 10004 (Unknown Guild). Everything else throws, which counts `retry` and re-arms an hour later:

- a 5xx;
- a timeout or network error;
- an edge refusal. `refuse()` answers 403 with `code: 0`, and `discordErrorCode` reads the code, not the status.

A 429 is retried inside `@discordjs/rest`; if it surfaces, it throws, which also means a retry. `GET /guilds/:guild` is on the edge's allowlist without a rate cap, so the sweep isn't refused. `inCache` is checked first.

The config switch doesn't govern fix a. That is right: it is a live removal, like a GUILD_DELETE. The owner should still know that `"off"` stops only the startup reconciliation, not this.

## 2. Fix b: the startup reconciliation (`src/guildDeletion.ts`)

**Which ids it scans.** It scans `guilds.id`, `channels.guildID` and `channeloptions.guildID`, all string columns. It skips `panels`, rightly: `owner_id` is also a user id there. Could a `guilds` row hold a non-guild id, such as a user id? Then `deleteAllData` would remove that user's personal panels. To check, I unshallowed `main` and read every `new Database(` ever added in the history (2,215 commits, `.ts` and `.js`). Each one passes a guild id. Tests' `"0"` and `"1"` fail the snowflake check.

**Shard math.** `shardOfGuild` is `(BigInt(id) >> 22n) % BigInt(shardCount)`, Discord's formula. `shardCount` is `gateway.shardCount`, the same value the edge gives its `WebSocketManager`, and it is fixed for the process's life (see above). If it were ever wrong, a present guild could be computed onto this process's shard without being in its `GuildState`. The REST check would then answer 200 and count `still_member`. A mutation test showed the suite catches a missing shard filter: removing it fails 4 of the 5 reconcile tests.

**Once per shard after its first READY.** `shardReady` fires only after a READY: a resume's `checkGuilds` runs only if READY set `waitingFor`. It fires once READY's GUILD_CREATEs are in, or after `WAIT_GUILD_MS`. `GuildState` handles the READY dispatch before that. A shard that never gets READY is never reconciled, which errs on the safe side. Its process also never emits `ready`, so if that is process 0, the sweep doesn't start either: pending rows wait, and nothing is deleted.

**Joins during the run.** A join can arrive between the check and the insert, or during the insert. The `present` re-check after the insert cancels the row, and the join's own cancel covers a join after the insert. A timer armed at the end of a run for a row canceled meanwhile finds no row to claim.

**Two processes.** They reconcile disjoint shards, and inserts use `onConflict().ignore()`. `processGuildDeletion` claims a row with a compare-and-set on `delete_after`, so a row armed by its scheduling process and also by process 0's startup sweep is checked once.

**Batching.** It reads 500 distinct ids per query, keyset-paged with `> after` on a string column. On Postgres, `ORDER BY` and `>` use the same collation, so the paging is consistent. It pauses 1 s after each full page. The dry-run test (1,200 ids, three pages) checks the paging.

**Timers.** A run that schedules 100 or fewer servers arms their timers. A larger run arms none, and process 0's hourly sweep takes over. Separately, process 0's startup sweep (`armFuture`) arms up to 100 not-yet-due rows, which may include rows from a big reconciliation.

**The sweep.**

- It checks due rows one a second (`SWEEP_GAP_MS`): at most 600 checks in 10 minutes, against Discord's limit of 10,000 invalid requests.
- An hourly tick is skipped while a sweep is still running.
- During an outage, failed checks re-arm an hour later. They were made a second apart, so the retries keep that spacing.

**The switch.**

- `"dry-run"`: no insert, no cancel and nothing armed (`toArm` stays empty); only logs and the `dry_run` counter.
- An unknown value means dry-run, with a warning.
- `"off"`: `guildReconciler`'s callback returns at once.

The NixOS option is an enum of the three values, default `"on"`, passed into config.json. The metric `interpunct_guild_reconciled_total{result}` is initialized to 0 for both labels.

## 3. The first production run (the report's owner section)

- **Count.** The SQL is correct. I ran it on Postgres 16 against a hand-made schema: it unions the three tables and keeps only snowflakes without a pending row. The caveat "minus the servers the bot is in" is right, and the dry run gives the exact number.
- **Timing.** The report is right on the main points: discovery takes about 100 s per 50,000 rows; deletion runs at 3,600 servers an hour from the first hourly sweep. One correction: not _all_ deletions start an hour later. Process 0's startup sweep arms up to 100 of the reconciled rows, and those are checked about 10 minutes after they were scheduled.
- **Logs.** One `not in READY, data deletion scheduled` line per server, once per server. The next start finds the row pending and logs nothing. Then one `deleted data` line per server from the sweep. At tens of thousands of servers, that is acceptable for journald, and useful: it is the audit trail of what was deleted and why. In dry-run mode, every start logs the full list again. That is fine for the one or two dry-run starts it is meant for, but dry-run shouldn't be left on.
- **Default: keep `"on"`, and deploy the first time with `"dry-run"`, as the report says.** The dry run is a count sanity check, not the safety gate. The safety comes from requiring two independent signals (not in READY; Discord's REST answer) before a deletion. Defaulting to dry-run would leave the privacy fix off, silently, until someone remembers to flip it, and future downtime removals would be missed too. If the owner wants a single extra guard for the first deploy, `services.interpunct.reconcileRemovedGuilds = "dry-run"` for one restart costs nothing.

## 4. `getThrottler` → `sharedIdentifyThrottler`

- **Pinned first.** `1dfe96f` extracts the function unchanged and adds `KNOWN BUG: a failed first fetch fails every later identify`; `0d4099e` fixes it and flips the test.
- **The fix is correct.** It is the same pattern as `getShardCount`: the `.catch` drops the cached promise only if it is still the current one, and it also keeps the rejection from being unhandled. The caller still receives the rejection.
- **No other cached rejections in `src/edge`.** I checked every `Promise`-typed variable and every map in the edge: the shard count and the throttler are the only cached promises.

## 5. Harness additions and the tests

- **`withholdReady`** skips READY and the GUILD_CREATEs after identify. `@discordjs/ws` times out waiting and re-identifies, which is still withheld. That is correct for "a shard that never gets READY".
- **`restart(…, { ready: false })`** waits for one `Ready` line instead of one per process. That is right when one process's shard is withheld.
- **`botRemovedDuringGap`** removes the guild without an event, then drops every gateway connection. The fake can't resume, so the shard re-identifies and the new READY lacks the guild. That is the real sequence.
- **`FakeGuild.unavailable`** makes an outage guild appear in READY but get no GUILD_CREATE, as Discord does.
- **Fail without the fix.** I reverted only the `src/` changes of `82c4484`, `a5379ff` and `0d4099e` in a worktree and ran the HEAD tests. All 10 new or changed tests failed: 2 unit, 1 edge, 2 in `data-deletion.test.ts`, 5 in `data-deletion-reconcile.test.ts`. The tests that pass without the fix were already passing on main, such as the unavailable-guild and outage cases.

## 6. The /privacy page

"deleted about 10 minutes later, once Discord confirms the bot is no longer in the server" is still accurate:

- for a removal the bot sees;
- for a removal during a gateway gap;
- for a few removals during a deploy, about 10 minutes after the restart.

The first run's backlog is a one-time cleanup of removals from before deletion existed, not the policy for a new removal, so the sentence isn't clearly wrong, and I left it alone. If the owner wants it exact for downtime, my suggested wording is: "…are deleted about 10 minutes later (if the bot was offline at the time, soon after it is back), once Discord confirms…". This is not a must-fix.

## 7. The merge of main (`b2e4312`) and `af8c495`

The code is identical to my own merge of `origin/main` onto `0dc5745`. `af8c495` only rewraps `botOutranks`' doc comment. One bookkeeping point for whoever runs the queue: the merge resolved `plans/cleanup.md`'s D5 line to the branch's `D5.1 running (session_…)`, not main's `D5.1 in review (head 0dc5745)`. Update it when merging.

## Nits (not fixed; for the follow-up list if wanted)

- `guildReconciled("scheduled", n)` counts rows whose insert was ignored, because a GUILD_DELETE inserted the same row in the same moment. This is harmless.
- In dry-run mode, every start logs the full list again (above).
- The report's "deletions start about an hour after the deploy" should say that up to 100 are checked about 10 minutes after the deploy (above).
- `interpunct_guild_reconciled_total{result="scheduled"}` and `still_member` could get an alert rule; this was already a follow-up in the report.

## Checks

All run in this container (Node 22, Postgres 16).

| check                                                                                                          | on                                                      | result                                              |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------- |
| `npm test` (SQLite)                                                                                            | `0dc5745` + main (same code as `af8c495` but a comment) | 127 files; 1222 passed, 1 skipped                   |
| `TEST_PG_URL=… npm test` (Postgres)                                                                            | same                                                    | 126 files passed, 1 skipped; 1223 passed, 1 skipped |
| the HEAD tests with the fixes' `src/` reverted                                                                 | worktree                                                | all 10 new/changed tests fail                       |
| the reconcile tests with the shard filter removed (mutation)                                                   | worktree                                                | 4 of 5 fail                                         |
| `data-deletion`, `data-deletion-reconcile`, `data-deletion-processes`, `guild-state`, `edge/gateway`, repeated | `af8c495`                                               | see below                                           |
| `npm run lint`, `npm run knip`, `npm run format:check`, `npm run website:build`                                | `af8c495`                                               | clean                                               |
| `nix build .#default`, `nix flake check --no-build`                                                            | `af8c495`                                               | pass                                                |
| the report's count SQL                                                                                         | Postgres 16, hand-made schema                           | correct count                                       |
