# Cleanup F2: flakes and data deletion

_Branch `claude/cleanup-F2`._

Each flake had a different cause. Three were test or harness bugs, fixed there. The data-deletion bugs were real bot bugs: each was pinned as a `KNOWN BUG` test, then fixed in its own commit.

Load means a CPU hog (8 busy loops on 4 cores) with 4 copies of the file running at once, 20 runs (40 for the unit test). Postgres runs use CI's environment (`CI=true INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`), on Postgres 16 here (CI uses 17).

## 1. timed-events "purges completed events older than 7 days" (test bug)

**Cause.** The test inserted its rows, waited for them to disappear, then checked right away that the output contained `[TEat2] purged 2`. The purge's DELETE commits before the bot logs that line. Under load the check ran before the line had reached the test through the pipe. Both failing runs had the rows gone and the line missing. The test also only worked if its inserts landed before the one-shot purge, 5 bot-minutes after startup.

**Fix.** The rows are seeded before the bot starts (`beforeStart`), so the first purge sees all of them. The test waits for the log line, then checks which rows remain. The expectations are the same.

**Numbers:** under load, **18/20** before and 20/20 after.

## 2. data-deletion "rejoining before the delay cancels the deletion" (test bug)

**Cause.** At 120×, the 10-minute delay is 5 s. The test passed only if the bot handled the rejoin's GUILD_CREATE within 5 s of recording the removal. When it didn't, the delayed check ran first. The fake had already re-added the bot, so the check found it "still a member" and removed the row. The cancel then found nothing, "rejoined" was never logged, and the test timed out.

**Fix.** The test holds Discord's answer to the check (new `discord.heldResponses`) until the rejoin has been handled. The rejoin then always finds the row. If the check asked before the rejoin and got "not a member", the bot fix in 5 keeps the data.

**Numbers:**

- Under load: 20/20 before on Postgres (it didn't happen naturally here) and 20/20 after on both Postgres and SQLite (this file and the new one).
- Fault injection (6 s delay on the rejoin's GUILD_CREATE): the old test fails with exactly the CI symptom ("still a member", no "rejoined" within 20 s); the new one passes.

## 3. edge-shards EADDRINUSE (harness bug)

**Cause.** `freePort()` let the kernel pick a port with `listen(0)`, then closed it. That port went straight back into the ephemeral range, which every other test's `listen(0)` (each fake Discord) and every outgoing connection (Postgres pools, the gateway, REST) draw from. edge-shards picks its port when the file loads but binds it only after the first describe block has run (tens of seconds). By then another process could hold it.

- Measured: a port `freePort()` returned was handed out again within the next 200 `listen(0)` calls in 5 of 200 tries.

**Fix.** Ports now come from below `ip_local_port_range`, which the kernel never hands out on its own:

- Each vitest worker gets its own block of 200 ports (by `VITEST_POOL_ID`; the parent's pid keeps separate runs on one machine apart).
- Each call takes the next port in the block, and a port that can't be bound right now is skipped.

Every fixed port the tests open goes through `freePort()`: the bot and edge metrics ports in `edge`, `edge-shards`, `metrics`, `monitoring` and `stats`. Every other server listens on port 0 directly.

**Numbers:** under load, plus a process holding about 1000 ephemeral ports at a time (standing in for the rest of the suite): **15/20** before (5 × EADDRINUSE) and 20/20 after. Without the port holder it didn't reproduce (20/20 before).

## 4. autodelete-storage "two rules added at once can't pass the server's limit" (test bug)

**Cause.** The test expected the add of "b" to get the last slot and "c" to get the limit. On Postgres, the two transactions run on separate pool connections and take the row lock in either order.

**Fix.** The test accepts either winner. It also checks, more strictly than before, that exactly the winner's rule is stored with id 2.

**Numbers:** on Postgres, under load, **36/40** before (`[{limit}, {id}]`) and 40/40 after.

## 5. Data deletion (bot bugs, pinned then fixed)

The pins are in `tests/scenarios/data-deletion-processes.test.ts`. It runs two bot processes behind the launcher, as in production. The guilds are on shard 1 (process 1). After a restart, process 0's startup sweep checks the pending deletions without the guild in its cache.

**Bug A: a re-invite during the due check lost to `deleteAllData`.**

- What happened: the check claims the row, asks Discord, and on "not a member" deletes the data. A rejoin while it asked deleted the row ("rejoined, data deletion canceled"), but the check went on and deleted the data of a guild the bot was in again.
- Pinned twice: from process 1's own timer, and from process 0 after a restart.
- Fix: the data is deleted in one transaction together with the claimed row, and only if the row is still there with the claimed `delete_after`. `Database.deleteAllData(onlyIf)` runs the guard first in the transaction.
    - If the rejoin's cancel or a newer removal came first, nothing is deleted. The log says "canceled or rescheduled during the check, data kept".
    - On Postgres, a cancel that arrives during the transaction waits on the row lock. The outcome is the same as a rejoin just after the deletion.
    - The guard works across processes because process 0's check and process 1's cancel meet at the same row.

**Bug B: a failed schedule insert was only logged, so that guild's data was never deleted.**

- Pinned by renaming `guild_deletions` while the bot is removed.
- Fix: the insert is retried after 1 minute, then doubling up to an hour, until it lands. A rejoin or a newer removal clears the retry timer. `cancelGuildDeletion` also clears the timer as soon as the join event arrives, so a retry can't fire while the cancel waits in the guild's queue.

**Checked:** on SQLite and on Postgres, with 2 bot processes, 20/20 under load each (with the data-deletion file).

## Checks

Final tree (merged with `main`):

- `npm test` on SQLite: 1118 passed + 1 skipped (the Postgres-only test).
- Postgres with CI's environment: 1120 passed.
- `npm run lint`, `npm run knip` and `npm run format:check` pass.

Commits were checked as I went: the affected files, lint, format and type-check. The full suite ran on the final tree, not on each commit.

## Not fixed (follow-ups)

- **The retry of a failed removal insert is in memory.** If the process stops while the database is still down, the retry is lost and that guild's data is never deleted. A durable fix needs a reconciliation, for example comparing the `guilds` rows with the guilds the bot is in across all processes, or a REST check per stale row. Owner: privacy/retention follow-up.
- **Stale settings cache in the guild's own process.** When process 0 deletes a guild's data (the startup or hourly sweep), process 1 keeps whatever it cached for that guild in `Database`'s process cache. This happens only in the hourly-sweep path after a failed check; after a restart the caches are empty. If the bot is re-invited, process 1 can serve the deleted settings (prefix, autodelete rules) from memory. A likely fix is to clear the process's cache for a guild when the bot leaves it. Not pinned: it needs a check that fails and then process 0's sweep, which is about a 30 s test. Owner: same.
- Within one process, a load that starts during the deleting transaction and finishes after it is covered by clearing the cache again after the commit.
