# Review of F2 (flakes and data deletion)

_Branch `claude/cleanup-F2` at `611d74a`, compared with `main` (merge base `992ed86^2`; `origin/main` has 13 more commits and merges cleanly). Reviewed on `claude/cleanup-F2-review`._

**Verdict: BETTER than main**, with the one must-fix below (fixed on this branch). Each flake is fixed at its cause, with no retries and no longer timeouts. The two data-deletion bugs from the F1 review are fixed correctly. The cross-process cache bug (C) is also fixed, but its test passed without the fix; that is fixed here.

## Must-fix (fixed here)

1. **The test for bug C passed on main's code** (`8cbc230`). The test "after process 0 deletes a guild's data, a re-invite starts from the default settings in process 1" sends `!help`, then `ip!help`, and expects one reply.
    - On main's code, the cached prefix `!` answers `!help` and `ip!help` gets no answer. That is also one reply, so the test passed without the fix. I ran it 3 times on main's `src/Database.ts`, `src/guildDeletion.ts` and `index.ts`; it passed each time.
    - The fix: the test also checks that the reply is help for the default prefix (`` `ip!help start` ``). On the old code, help names `` `!help start` ``.
    - Now it fails on main's code ("expected '…' to contain '`ip!help start`'") and passes on the branch.
    - This adds an assertion; the expected output is unchanged.

## Should-fix (fixed here)

- **`freePort()` had no safe fallback** (`4aec4fa`). The port blocks need `ip_local_port_range` to start above 10,200. If the file says something else, it broke:
    - Range starting at 10,000–10,199: the port was `NaN`, and `listen` threw.
    - Range starting lower (some tuned hosts use `1024 65535`): the block count was negative, which puts the ports inside the ephemeral range.
    - Unreadable contents: the port was `NaN`.

    In all three cases it now lets the kernel pick, as before F2. The five files that use it pass.

## 1. Flake fixes

All four are fixed at their cause.

- **timed-events purge.** The rows are now seeded in `beforeStart`, so the one-shot purge (5 bot-minutes after startup) sees all of them. The test waits for `[TEat2] purged 2 …`, which is logged after the DELETE, and then reads the rows. The expectations are the same. The `PURGE:` search prefix keeps other tests' rows out of the check.
- **data-deletion "rejoining before the delay".** `heldResponses` is a sound harness feature:
    - The fake handles and records the request (state changes included), then holds only the HTTP answer until the promise settles. This matches `slowResponses`, and `useBot` clears it after each test.
    - The test holds the membership check until "rejoined" is logged. The rejoin then always finds the row, whatever the load.
    - Nit: clearing the map doesn't release a response that is already held. If a test fails between hold and release, that one request hangs until the bot stops. Teardown doesn't hang, because `afterAll` stops the bot before the fake. Not worth a change.
    - What the test covers changed slightly: under load it may now test "rejoin after the delay, during the check" rather than "before the delay". Both must cancel, and the new process test covers the "during the check" case directly.
- **edge-shards EADDRINUSE.** The cause is right: a port that `listen(0)` picks and then releases goes back into the ephemeral range. The fix takes ports from below `ip_local_port_range`, in one block per vitest worker, each checked bindable.
    - **CI runners and WSL2:** these are Linux; the range is read from `/proc` (here `32768 60999`).
    - **macOS and Windows:** there is no `/proc`, so the default 32768 is used. Their ephemeral range starts at 49152, so 10,000–32,767 is below it.
    - **Hyper-V excluded ranges:** a port that can't be bound is skipped.
    - **nix sandbox:** the nix build runs only `docs-examples.test.ts`, which doesn't use `freePort()`.
    - **Fallback:** see should-fix above.
    - **Collisions:** the slot is `ppid*7 + VITEST_POOL_ID` mod about 113 blocks. Two concurrent runs on one machine can share a block, and only the bind check separates them; that is still far better than before.
- **autodelete-storage.** The test accepts either winner of the row lock. It still requires exactly one `{id: 2}` and one `{limit: 2}`, and it now also checks that the stored rule is the winner's. This is not weaker.

**Under load** (4 copies of the file at once, 8 busy loops on 4 cores, Node 24, CI's environment):

| file                                    | SQLite | Postgres 16 |
| --------------------------------------- | ------ | ----------- |
| `timed-events`                          | 20/20  | 20/20       |
| `data-deletion`                         | 20/20  | 20/20       |
| `data-deletion-processes` (2 processes) | 12/12  | 12/12       |
| `edge-shards`                           | 20/20  | —           |
| `autodelete-storage` (unit)             | —      | 40/40       |

## 2. Privacy fixes

### `deleteAllData(onlyIf)` and interleavings

`processGuildDeletion` claims the row (compare-and-set to `retryAt`) and asks Discord. On "not a member", it deletes the data in one transaction, together with `DELETE guild_deletions WHERE guild_id AND delete_after = retryAt`, which runs first. A rejoin's cancel deletes by `guild_id` alone.

| rejoin (or new removal) lands…                               | result                                                                                                                                                                                                                                    |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| before the claim                                             | claim updates 0 rows; nothing happens ✓                                                                                                                                                                                                   |
| after the claim, before Discord answers                      | Discord says member → "still a member" path ✓; or the answer was "not a member" but the row is gone/changed → guard deletes 0 → "data kept" ✓                                                                                             |
| during the transaction (Postgres)                            | the guard's DELETE holds the row lock; the cancel (or the new removal's upsert) waits, then finds no row. Data is deleted, and the bot is in the guild with empty settings, the same as a rejoin a moment after the deletion. Acceptable. |
| during the transaction (SQLite, tests only)                  | in-process: the single-connection pool serializes; cross-process: SQLite's write lock and busy timeout. Same outcome as Postgres.                                                                                                         |
| after the commit                                             | cancel finds nothing; settings start from the defaults ✓                                                                                                                                                                                  |
| new removal during the check (upsert changes `delete_after`) | guard deletes 0 → data kept; the new removal's timer handles it ✓                                                                                                                                                                         |

The check runs in whichever process holds the timer or the sweep. The cancel runs in the shard's process. They meet at the same row, so the guard works across processes. I found no path where data is deleted while the bot is in the guild, apart from the "during the transaction" row, which can't be told apart from a later rejoin. Unavailable guilds and restarts are unchanged from main. An outage GUILD_DELETE never schedules a deletion. A restart's initial GUILD_CREATEs don't cancel one, but every deletion asks Discord first, and process 0 doesn't have other shards' guilds in its cache, so it always asks.

### Schedule-insert retry

- **Bounded:** the first retry is after 1 minute, then the delay doubles to 1 hour (`Math.min(retryMs * 2, RETRY_MS)`). It retries every hour until the insert lands, as intended.
- **Cleared on rejoin:** `cancelGuildDeletion` clears the timer at once, and again when its turn in the guild's queue comes.
    - The second clear matters: a schedule that is ahead in the queue may fail after the first clear and set a retry timer.
    - A retry that has already fired enqueues its schedule ahead of the cancel. The cancel then removes the row and the check timer that the retry armed.
- **Replaced by a new removal:** `setGuildTimer` replaces the timer, and the delay restarts at 1 minute.
- **Leak-free:** the timer deletes its own map entry when it fires, and the timer is `unref`'d. The retry is in memory, so it is lost on a restart; the report says so.
- **Missed rejoin:** if the rejoin is never seen as a join (e.g. a new session after a failed resume), the retry still inserts the row. The check then finds the bot is a member, so the data is kept.

### `Database.forget` and the cache

- `forget` runs on `left` and on `joined`, in the process that owns the shard, so a re-invite reads the database again. With the test fix above, this is now proven.
- `getOrLoadData`'s `finally` deletes the `loading` entry only if it is still its own. A forget during a load therefore can't drop a newer load's entry. ✓
- **A narrow window remains (follow-up, not must-fix).** `this.cached[name] = …` re-creates a forgotten entry from whatever that instance loaded.
    - Instances are short-lived (one per command or event), so only a load in flight across a `forget` can do this.
    - After `left`, any such stale entry is cleared again by the later `joined`.
    - After `joined`, a stale entry needs this sequence: the re-invite arrives while process 0's deleting transaction is open (milliseconds), and a message in the guild starts a load in that window. On Postgres (READ COMMITTED), that load still reads the old row. Process 1 would then serve the deleted settings from memory until its next `forget` or a restart. The database stays clean.
    - A fix: call `forget` again after `cancelGuildDeletion` settles (the cancel waits for the deleting transaction's row lock). Add a per-guild generation number that `forget` increments, so a load that started before a `forget` doesn't write to the cache.
- **Other per-guild caches:** I checked the module-level maps in `src/`. None holds stored settings:
    - `pinbottom/repost` `lastPosted`: a throttle.
    - `tickets/create` `opening`/`created`: in-flight and 30 s entries.
    - `autodelete/pause` `denials`: counters.
    - `quickrank/reactions` `waiting`: in-flight.
    - `dispatcher` `newest`: in-flight.
    - `TimedEventsAt2` `memory_events`: timers under the in-memory threshold. This is pre-existing: `deleteAllData` deletes `timed_events_at2` rows but not a process's in-memory timers. Those are short, and they act in a guild the bot has left.

## 3. Pin first

- `8b99e16`: the three `KNOWN BUG` pins pass on the pre-fix code (checked in a worktree at that commit), and they assert the wrong behaviour ("deleted data" printed, or the data never deleted).
- `3671410`: the cache pin passes at that commit.
- The fixed tests, run on main's `Database.ts`, `guildDeletion.ts` and `index.ts`:
    - the retry test fails waiting for "left, data deletion scheduled";
    - the two re-invite tests fail waiting for "canceled or rescheduled during the check". That is a timeout on a log line main doesn't have, not on the data check. The pins already show the data loss, so this is acceptable.
    - the cache test failed only after must-fix 1.

## 4. Suite runs

Node 24.22 (CI's `.nvmrc`; the container's default Node 22 was not used), 4 cores, Postgres 16 (CI uses 17), with CI's environment (`CI=true`; the Postgres runs also set `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`).

| tree               | database | result                  | wall time |
| ------------------ | -------- | ----------------------- | --------- |
| F2 `611d74a`       | SQLite   | 1119 passed + 1 skipped | 237 s     |
| F2 `611d74a`       | Postgres | 1121 passed             | 250 s     |
| review head, run 1 | SQLite   | 1119 passed + 1 skipped | 237 s     |
| review head, run 2 | SQLite   | 1119 passed + 1 skipped | 236 s     |
| review head        | Postgres | 1121 passed             | 246 s     |

On the review head, `npm run lint`, `npm run knip`, `npm run format:check` and `npm run website:build` all pass (website: 250 pages, links OK). No new flakes in the three full runs.

## 5. Conflicts with D1 (`claude/cleanup-D1`, not reconciled)

- `git merge-tree` reports no textual conflicts with D1, nor with `origin/main`.
- D1 removes methods from `src/Database.ts`, in other parts of the file. It also changes `index.ts` imports (`src/fancy/lib/…` → `src/lib/…`) and the `unhandledRejection` handler, not the `guildState.events` block that F2 changes.
- D1 edits the first comment line of `tests/scenarios/timed-events.test.ts` (the path), and F2 edits that file's body. It merges cleanly.
- F2's new test imports only `vitest` and the harness, so D1's moves don't break it.
