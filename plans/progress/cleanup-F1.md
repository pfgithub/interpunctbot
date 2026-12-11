# Cleanup F1: three flaky tests

_Branch `claude/cleanup-F1`._

Each flake had a different cause: one ordering problem in a test, one test waiting for the wrong thing, and one real race in the bot (fixed). Looking for the same patterns also found:

- seven more tests that read state before the bot had written it
- a random-port collision in edge-shards
- a harness problem in the `timerScale` files
- one more small bot race, reported here, not fixed

## 1. edge-shards "ip!stats counts every bot process's servers" (test ordering)

**Cause.** Each bot process behind the launcher reads its own gateway connection. The test delivered three guilds (one on shard 0, two on shard 1) and sent `ip!stats` on shard 0 straight away. Nothing made the shard-1 process read its GUILD_CREATEs before the shard-0 process collected every process's numbers. The CI log (run 48691960010) shows `Servers: 2 total`: one of the shard-1 guilds hadn't arrived yet.

**Fix.** The test waits for each guild's `[guild] joined` log. That line is logged from the raw-event handler in the same synchronous step in which discord.js adds the guild to its cache.

**Evidence.** Running the old test on its own (60 runs under the CPU hog) didn't reproduce it. Running the whole file in a loop next to other loops (round 2 below) did, once in 25 runs, with the CI message (`2 total`); the fixed file passed 25/25. With a temporary 300 ms delay on the fake's dispatches to shard 1, the old test always fails (`1 total`) and the new one passes.

The same loop found a second flake in this file: the "two bot processes" block picked the edge's metrics port at random from 47000–48999, which is inside Linux's ephemeral range. The edge then exited with `EADDRINUSE` (1 in 25). It now uses `freePort()` (the kernel picks the port), moved into the harness from `edge.test.ts`; `metrics.test.ts`, `stats.test.ts` and `monitoring.test.ts` had copies of it and use the shared one now.

## 2. button-games "battleship … place the carrier" (test waited for the wrong thing)

**Cause.** `updateGameState` (`src/commands/fun/buttongames/tictactoe.ts`) sends the redrawn message (type 7) first and writes the `games` row after it. The test read the row as soon as the response arrived. That is the CI failure: `expected [ false, true, true, true, true, true ]`, the carrier not placed yet. Players can't see this: clicks on a game are serialized by the per-game lock, so the next click reads the row after the write.

**Fix.** `savedGame(bot, rows)` (new `tests/harness/games.ts`) waits until the row has the stage that the response's buttons carry (`GAME|<id>|<kind>|<stage>|…`). The same race was in the connect4 win test (`button-games`) and the tic tac toe win test (`buttons-panels`), which now use it too. The tic tac toe check is stricter than before: it reads that game's own row instead of asking whether any won TTT game exists in the table.

**Evidence.** With a temporary 300 ms delay before the write, the old tests fail with exactly the CI message (and connect4 with `expected 'playing' to be 'winner'`); the new ones pass. Under load on Postgres it did not happen naturally: 20/20 before and 20/20 after.

## 3. data-deletion "rejoining before the delay cancels the deletion" (bot race, fixed)

**Cause, Postgres: a bot race.** `index.ts` logged `[guild] left, data deletion scheduled` _before_ `scheduleGuildDeletion` inserted the `guild_deletions` row. `cancelGuildDeletion` (on the rejoin's GUILD_CREATE) ran its delete independently. With a Postgres pool the two queries run on different connections, so the delete could run first, find no row and log nothing. The row was then inserted, and only the membership check 10 minutes later ("still a member, data deletion canceled") kept the data. The test waited 20 s for "rejoined". No data was lost, because of that check, but a rejoin didn't cancel anything.

- **Pinned:** `KNOWN BUG` test, Postgres only (36f207d). It holds an uncommitted row for the guild in another transaction so the bot's insert waits, rejoins, then lets the insert go. That reproduces the bug deterministically: 5/5 runs. It's skipped on SQLite, whose single connection runs the queries in order. `openDb(bot)` in the harness gives a test its own connection.
- **Fixed:** schedule and cancel for one guild now run one after another, in event order (`inOrder` in `src/guildDeletion.ts`). The "left" line is logged once the row is stored. The test was flipped (8c4fbf8).
- **Under load (Postgres, CPU hog):** old tree **5/12 file runs failed**, every one with exactly this symptom (log: left → no rejoined → still a member). Fixed tree: 12/12 passed. On SQLite under the same load, both trees passed 12/12.

**Cause, SQLite under CPU load: the harness.** `tests/harness/fast-timers.cjs` divided _every_ timer of 1 s or more, libraries' timeouts included. At this file's 120× that meant:

- the knex pool's 60 s acquire timeout became 0.5 s, and its 30 s connect timeout 0.25 s
- @discordjs/rest's 15 s request timeout became 125 ms
- discord.js's 15 s gateway timeouts became 125 ms

With every bot write delayed by 200 ms, this file failed with `KnexTimeoutError … could not cancel data deletion`: the rejoin's cancel query is the one that times out, so "rejoined" is never logged. I couldn't get that CI/SQLite failure's log, so this is the likely cause rather than a confirmed one. A REST call slower than 125 ms would also have been aborted and retried. Now only timers set by the bot's own code (not `node_modules`) and by discord.js's `Collector` (the collectors the bot starts, which tests shorten on purpose) are scaled. A temporary log confirmed that the tarn, REST, undici and sweeper timers are kept and the bot's timers scaled. The six `timerScale` files pass.

## The same pattern elsewhere

I delayed every insert, update and delete in the bot by 200 ms (temporary patch of `built/src/db.js`) and ran the whole suite. Fixed:

- `welcome-goodbye` and `channels` `run()`: waited for the first message plus 100–150 ms. `messages set welcome/goodbye` and `pinbottom` post warnings first, then read and write settings, then reply, so the reply (and the stored setting) could come later. They now wait for the first non-warning reply; the 150 ms after it still checks nothing else is posted.
- `error-reports` "a crashing command is one report…": the report is written after the reply; the test waited a fixed 200 ms. It now waits for `count` 2, with the same assertion after.
- `autodelete-permissions` "pausing cancels the channel's pending deletes": it read `timed_events_at2` 60 ms after the last message. It now waits for the 5 rows.
- `framework` "user errors and internal errors, in each style" (new on main): it read `error_reports` right after the crash reply. It now waits for the same assertion.

What the sweep still fails on (not changed):

- Slash commands answer "✓" or defer (type 5) when handling is slow: that's the intended slow path, not a race (`slash-commands`, `docs-examples`, `tickets`, `usage`).
- **Bot race, reported, not fixed:** `autodelete-permissions` "pauses after repeated denials…". When the 5th denial decides to pause, `autodeleteAllowed` (`src/autodeletePause.ts`) forgets the in-memory denial count _before_ `setAutodeletePaused` has stored the pause. A matching message in that window starts a new count and still gets a (futile, 403) delete queued. If its delete is queued after `cancelDeletesInChannel`, it isn't canceled. Low impact (one extra failed delete per message in the window, no error report). Pinning it needs a way to slow one DB write (e.g. the row-lock trick from 3, on the rule's row), so I left it for the task that owns autodelete.

## Load runs

The CPU hog was 8 busy loops on 4 cores, with the before/after loops running at the same time. "Before" is 5d6cfcb (the base); "after" is this branch merged with main.

| config                        | test                          | before                                         | after |
| ----------------------------- | ----------------------------- | ---------------------------------------------- | ----- |
| SQLite, hog                   | edge-shards stats (test only) | 60/60                                          | —     |
| Postgres, hog, cache sweep on | button-games battleship       | 20/20                                          | 20/20 |
| Postgres, hog, cache sweep on | data-deletion (file)          | **7/12**                                       | 12/12 |
| SQLite, hog                   | data-deletion (file)          | 12/12                                          | 12/12 |
| SQLite, hog                   | edge-shards (file)            | **23/25** (stats "2 total"; edge `EADDRINUSE`) | 25/25 |

Fault injection (deterministic, before → after): shard-1 dispatch delay (flake 1), DB write delay (flake 2 and the sweep), Postgres row lock (flake 3).

Full suite on the final tree (merged with main at f6df0b3): SQLite 518 passed + 1 skipped (the Postgres-only test); Postgres 519 passed, with `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1` as in CI. I ran Postgres 16 from Ubuntu here; CI uses 17. `npm run lint` and `npm run knip` pass. `npm run format:check` fails only on `plans/cleanup.md`, which comes from main as it is (not touched here).

## Bot code changed

`src/guildDeletion.ts` and `index.ts` (one line moved), for the data-deletion race. Nothing else in the bot.
