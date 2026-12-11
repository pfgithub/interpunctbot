# Review of F1 (flaky tests)

_Branch `claude/cleanup-F1` at `3543cc5`, compared with `main` at `caf0a82`. Reviewed on `claude/cleanup-F1-review`._

**Verdict: BETTER.** All three flakes have a real cause and a real fix. The data-deletion bug was pinned as a `KNOWN BUG` test first and fixed in its own commit, and the fix is correct. No test was weakened. **No must-fix items.**

On the review branch:

- a merge of `main` (`8ffde56`, no conflicts)
- one comment-only commit (`256a2d7`): `freePort`/`openDb` had been put between `dbJson`'s doc comment and `dbJson`, and `games.ts` named `tictactoe.ts`, but `updateGameState` is in `buttongames/core.ts` since C0's split.

## 1. No test was weakened

- **Skipped:** only the new Postgres-only test is skipped, and only on SQLite (`it.skipIf(!process.env.TEST_PG_URL)`). It holds a row lock, which needs a second connection; SQLite has one. No existing test is skipped.
- **Timeouts:** none were raised. The `KNOWN BUG` version waited up to 15 s for the "still a member" line; the fixed version dropped that argument.
- **Assertions:** none were loosened. Two got stricter:
    - the tic tac toe check reads that game's own row instead of "any won TTT game in the table";
    - the data-deletion test now also checks the row is gone right after the rejoin, and that the delayed membership check never runs.
- **Waiting helpers:** each one waits for a real condition.
    - `savedGame()` waits until the row's `stage` equals the stage in the response's button ids. The bot increments `stage` on every update (`core.ts` `updateGameState`: `stage: ikey.stage + 1`), so an old row can't match.
    - The edge-shards test waits for each guild's `[guild] joined guild=<id>` line. It is logged from `src/transport/guilds.ts:136` after `guildState` has the guild, and `guildCount` is `guildState.size`.
    - `freePort()` lets the kernel pick the port (`listen(0)`). The port could in theory be taken before the edge binds it, but that is far less likely than a random port in the ephemeral range.
    - The `run()` helpers in `welcome-goodbye` and `channels` wait for the first message that is not a warning. The 150 ms sleep after it is the old "nothing else is posted" check, kept as it was. The removed `settle` parameter had no callers that passed it.
    - `error-reports`, `framework` and `autodelete-permissions` use `vi.waitFor` on the same assertion, or on a precondition of it.

## 2. The data-deletion fix (`src/guildDeletion.ts`, `index.ts`)

**Order of commits:** `36f207d` pins the bug as `KNOWN BUG: … doesn't cancel it (only the check after the delay does)`. That test expects the "still a member" path and no "rejoined" line. `8c4fbf8` fixes the bug and flips the test, and its commit message says why. Correct.

**The fix:** `inOrder(guildId, fn)` chains each schedule and cancel for a guild behind the previous one. The chain is extended synchronously, when the event handler runs, so the operations run in gateway event order.

I checked each point you asked about:

- **Memory leak:** none. When an operation settles, `done` deletes the map entry if it is still the last one in the chain. If a later operation was queued, that operation deletes the entry when it settles. `run.then(done, done)` handles a rejection, so it doesn't produce an unhandled rejection either.
- **An error blocking later operations:** it doesn't. The next operation chains on `prev.catch(() => {})`, so a rejected schedule or cancel doesn't stop the next one. The caller still gets the rejection and logs it (`index.ts` `.catch → log.error`). Only a query that never settles would block that guild's queue. knex has no query timeout, but `guild_deletions` sees only short single-row statements, so I don't see a way for that to happen.
- **Across bot processes:** schedule and cancel for a guild both come from that guild's shard, which is handled by exactly one process, so a per-process queue is enough. Two things are outside the queue: the startup and hourly sweep (one shard, every guild) and the timer-driven `processGuildDeletion`. Both use the compare-and-set claim on `delete_after`. A cancel deletes by `guild_id` alone, so it also removes a claimed row, and the claim's final delete then finds nothing. That matches main.
- **Data is still deleted when it should be:**
    - A removal with no rejoin still inserts the row, arms the 10-minute timer and logs "left" (now after the insert).
    - Leave → rejoin → leave now ends with the row present. On main, the cancel's delete could land after the second insert and drop that row, which kept the data: the privacy direction. The fix closes that too.
    - If the insert fails (database down), the deletion is lost and an error is logged. That is the same as main, but see the note below.
- **Data deleted when it shouldn't be:** nothing new. One race exists on main and remains: a timer or sweep that has already found the bot not in the guild (cache miss, then REST 403/404) runs `deleteAllData()` even if a re-invite arrives during that check. This only happens after the 10-minute delay has passed, so the deletion was due. It is low impact. Noted, not a must-fix.

**Test:** `wait_event_type = 'Lock'` is counted in `current_database()`, and each bot has its own database, so other test files can't affect the count.

Note for later (on main as well, not caused by F1): a failed `scheduleGuildDeletion` insert is only logged, and nothing retries it. The data of a guild that removed the bot during a database outage is then never deleted. Worth a queue item for whoever owns privacy and retention.

## 3. `fast-timers.cjs` scaling only the bot's timers

Each timer's caller is found from a stack trace. A timer is scaled if its first frame outside node internals and this file is not in `node_modules`, or is discord.js's `Collector.js`. If a library sets `Error.stackTraceLimit = 0`, the timer falls back to being scaled, which is the old behaviour, so it fails safe.

Per-test times in the six `timerScale` files are the same on both trees (verbose run, branch / main):

| test                                                      | branch   | main     |
| --------------------------------------------------------- | -------- | -------- |
| `long-timers` "vote … ends after 60 s"                    | 1019 ms  | 1020 ms  |
| `message-tools` "randomword … 10 (bot) seconds"           | 2042 ms  | 2016 ms  |
| `reaction-games` "trivia full game"                       | 2043 ms  | 2055 ms  |
| `autodelete-permissions` "pauses after repeated denials…" | 7636 ms  | 7619 ms  |
| `data-deletion` "rejoining before the delay…"             | 7528 ms  | 7520 ms  |
| `timed-events` "a burst of 1,000 due events…"             | 20427 ms | 20386 ms |

The six files take 39.2 s together on the branch and 38.6 s on main. No test hangs or slows down.

## 4. Suite runs

Run here with CI's environment (`CI=true`; Postgres runs also set `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`), Node 24.24.0, 4 cores, Postgres 16 (CI uses 17).

| tree                          | database    | result                 | wall time    |
| ----------------------------- | ----------- | ---------------------- | ------------ |
| F1 `3543cc5` run 1            | SQLite      | 518 passed + 1 skipped | 105 s        |
| F1 run 2                      | SQLite      | 518 + 1 skipped        | 104 s        |
| F1 run 3                      | SQLite      | 518 + 1 skipped        | 105 s        |
| F1 run 1                      | Postgres 16 | 519 passed             | 110 s        |
| F1 run 2                      | Postgres 16 | 519 passed             | 113 s        |
| main `caf0a82`                | SQLite ×2   | 519 passed             | 104 s, 105 s |
| main                          | Postgres 16 | 519 passed             | 110 s        |
| review head, merged with main | SQLite      | 519 passed + 1 skipped | 108 s        |
| review head                   | Postgres 16 | 520 passed             | —            |

Main has 519 tests without F1's new one because C0 added tests after F1's last merge.

**Under load:** 8 busy loops on 4 cores, F1 tree, 10 runs of each file:

| file            | database | passed |
| --------------- | -------- | ------ |
| `edge-shards`   | SQLite   | 10/10  |
| `button-games`  | SQLite   | 10/10  |
| `button-games`  | Postgres | 10/10  |
| `data-deletion` | SQLite   | 10/10  |
| `data-deletion` | Postgres | 10/10  |

One run of the six `timerScale` files on main (not under load) failed one test. I didn't capture which one, and it didn't happen again on the next run. I didn't count it as evidence either way.

## 5. Checks

On the review head (F1 merged with main, plus `256a2d7`), these pass: `npm run lint` (exit 0), `npm run knip` (exit 0) and `npm run format:check`.

## 6. The autodelete pause race: real, for G1

`src/autodeletePause.ts:89–92`:

```ts
forget(key);                                              // :89 denial count dropped
if (await db.setAutodeletePaused(rule.id, channelId, true)) { // :90 pause not stored yet
	…
	const canceled = await cancelDeletesInChannel(guildId, channelId); // :92
```

While `:90` is awaiting, another matching message in that channel can be handled (`index.ts`, `applyAutodelete` → `autodeleteAllowed`). Its `rule` was loaded before the pause was stored, so `paused` is false (`:50`). It finds no denial entry, starts a new one at `count = 1` and returns `true` (`:84–87`). The caller then queues the delete (`queueEvent` right after the `autodeleteAllowed` call in `applyAutodelete`). If that insert lands after `cancelDeletesInChannel` (`:92`), the delete stays queued and fails with a 403 when it is due. The impact is what the worker said: futile deletes, counted in metrics, no error report.

A possible fix: keep the entry (marked "pausing") until the pause is stored, so matches in the window return `false`.

A related problem is on main too, for the same queue: `Database.setAutodeletePaused` (`src/Database.ts:406–423`) reads the whole `autodelete` JSON, changes it and writes it back. A concurrent `autodelete add`/`remove` can therefore lose either write.
