# Review D4.2: framework, edge, transport, lib, events, top-level files

Reviewer: an independent session. Branch reviewed: `claude/cleanup-D4.2` at `4255844f` (28 commits on `main` `c08b524`), plus its two later commits up to `08134a20` (section 7). Review fixes are on `claude/cleanup-D4.2-review`, which has `08134a20` merged in.

## Verdict: BETTER than main

Every bug fix is real and correct, and each is minimal. All but the launcher fix were pinned before the fix. The dead-code removals are really dead. The merged helpers give identical results for every caller. The rewritten comments are accurate apart from four, now fixed. The migrations changed in comments only. The review found one pre-existing edge bug the pass missed (a failed first GET /gateway/bot wedges the bot until the edge restarts); it is pinned and fixed here.

## Must-fix (done on this branch)

| commit                                                                                                                | what                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `framework: two comments the D4.2 pass left wrong`                                                                    | `runtime.ts`'s header listed `lib/event_eval.ts` among the users of `framework`, but it doesn't import it: runtime.ts hands it the feature-event runner. `ArgError` had two doc comments in a row (the D3 `NotPromise` pattern again).                                                                                                                                                                                                                                                                                                                                                            |
| `Pin a known bug: the edge keeps a failed shard count for good` + `Fix the edge: a failed shard count is asked again` | Pre-existing, in the reviewed area. `getShardCount` cached GET /gateway/bot's promise even when it rejected. With `edge.totalShards` unset (the NixOS default), one failed answer at edge start (an outage, or the network not up yet) refuses every later hello. The bot process exits on a refused hello and the launcher restarts it every 5 s, so the bot stays offline until someone restarts the edge. Fixed by dropping a rejected promise if it is still the cached one. The test uses a 404: `@discordjs/rest` drops its token on a 401, so a 401 would fail every later request anyway. |
| `context, config: two comments made exact`                                                                            | `avatarUrl`: "the default one for their id" (a legacy discriminator user's default comes from the discriminator). `slashCommandServer`: "set (to anything)" (an empty string doesn't count).                                                                                                                                                                                                                                                                                                                                                                                                      |

## 1. Bug fixes

- **setEditInterval `end()` during a run.** Real: trivia ends its interval from inside the callback. It was pinned first (`tests/unit/lib-edit-interval.test.ts`). The fix is an `ended` flag that is checked after the callback and in `trigger`. Nothing else changes.
- **Edge hello disconnect.** Real: `closed` was set, but the hello went on to claim `owned` after the await. It was pinned first with a slow fake Discord. The fix (`if (closed) return`) is minimal. The same await in `start` cannot race this way: by then the shard count promise is already settled, and a socket `close` (I/O) can't run between the await and its microtask continuation.
- **ordinal.** Real (`111st`), pinned since B3; the fix is correct. The only caller (speedrun) passes positive integers (`isPlace`), so the new `%` arithmetic can't differ on negatives or fractions.
- **Dispatcher.** Both were B3 pins. The original 2024 bot had both bugs: `origin/master:index.ts` lowercased the content against the stored prefix, and it took the first reverse-sorted name and gave up if that failed the word check. The new rules: the prefix compare ignores case, and the longest name that ends at a space or at the end of the text wins. The docs say nothing about case-sensitive prefixes, and the custom-commands help already says names aren't case sensitive. **Inputs that change**, from the registry (18 pairs, all `warn`/`warn eventually` and `settings …`): text that starts with a multi-word name and continues without a space, like `ip!settings prefixes` or `ip!warn eventuallyx`. That text used to reach the fallbacks (custom commands, docs pages, "not found") and now runs the shorter command. No docs page is reachable that way (checked against `globalDocs`). A custom command named, say, `settings prefixes` used to run and is now shadowed by `settings`. A custom command named `settings foo` was already shadowed, so this is the consistent rule, but it is a user-visible change for that rare name. Acceptable; noted for the owner.
- **ilt null.** Real (`typeof null === "object"`), pinned, and the fix is minimal. `reportILTFailure` is now synchronous. A synchronous throw from `reportError` would now reject `ilt` instead of a voided promise. Both outcomes are unhandled, and `reportError` doesn't throw.
- **Database cache generation.** The race it fixes is real. Races checked:
    - Re-invite while process 0 deletes: the owning process forgets, `cancelGuildDeletion` waits for process 0's commit, then it forgets again. The wait holds on Postgres because process 0's transaction deletes the `guild_deletions` row, and the cancel's DELETE blocks on that row lock. On SQLite, writes are serialized.
    - The `loading` map: `dropCache` clears it, and an old load's `finally` only deletes its own entry.
    - A load started during `deleteAllData`'s transaction is invalidated by the second drop.
    - Two processes: each one's generation is local, which is enough because each process forgets on its own join and leave events.
    - Memory: one map entry per guild joined or left during the process's life. Entries can't be pruned, because a deleted entry would make generation-0 instances current again. That is small, and bounded by churn.

    **Nit, not fixed:** a stale instance's `_set` now writes a scratch object instead of the cache. If a newer instance cached the old value between the forget and that `_set`, the cache stays stale until the next forget. Before this change, `_set` would have written the new value. The window is a handler spanning the guild's join (or the few ms of the cancel). A follow-up could make a stale `_set` delete the field from the current cache entry instead.

- **Launcher.** Not pinned, for a stated reason. The reasoning holds, with one narrower precondition than the report gives. With one bot process, `stop()` sees no children and exits at once. The hang needs another process still shutting down 5 s after the crash. **Reproduced by hand**, with stub `main.js` processes via `INTERPUNCT_APP_ROOT` and 2 processes: process 0 crashes at 0.5 s, SIGTERM goes to the process group at 1.5 s, and process 1 takes 7 s to exit. The old launcher forked a new process 0 at 5.5 s and was still running at 13.5 s. The fixed one exited after process 1. The fix is minimal.

## 2. Dead code and merged helpers

- **Truly dead:** `RestProxyStats`/`GatewayRelayStats` (nothing read `.stats`; the REST one grew a key per unmatched path), `Framework.textCommandNames`, `Database.cache` and `logError`'s `_atEveryone`/`additionalDetails` (its only caller passes one argument). `logError`'s posted text is byte-identical. `nix/` and `demo/` don't use any of them either.
- **mergePings:** the same sets in the same order as the inlined code, and the same `everyone`. `prefixView`'s legacy branch now also merges the prefix's pings. Only `interactions.ts` reaches that branch, and it passes `raw(marker)` (no pings). `text.ts` passes its pinging prefix only for layouts, which take the `prefixLayout` branch, and that branch already merged. The result is unchanged.
- **comparePositions:** `similarRoles` used position descending, then shorter id first, then lexicographic order. That is numeric ascending for snowflakes, the same as `comparePositions(b, a)`.
- **ELEMENT_PREFIX, snowflakeTime, discordErrorCode:** the same values and code. `discordErrorCode` returns `undefined` for a non-number code, which the old `errorCode` didn't, but the only comparison is `=== 40060`.

## 3. mentionsSetterCanSend

The results are the same. `hasMentionEveryone(ctx)` is now evaluated eagerly instead of inside `has()`; it is a pure read. A role outside the guild (or no guild) gives `false` as before.

## 4. The privacy KNOWN BUG

Confirmed against Discord's gateway docs (docs.discord.com, "Gateway Events" and "Gateway"):

- READY's `guilds` are "the guilds of which your bot is a member", sent as unavailable guild objects.
- GUILD_DELETE is "sent when a guild becomes or was already unavailable due to an outage, or when the user leaves or is removed from a guild".
- Only a RESUME replays missed events.
- Nothing promises a GUILD_DELETE, after a fresh IDENTIFY, for a removal that happened while the bot was disconnected. A guild the bot was removed from is simply not in READY.
- Unavailable guilds are in READY, so an outage is not mistaken for a removal.

**The gap is wider than "while the bot is down."** `GuildState`'s READY handler (`src/transport/guilds.ts`) drops the shard's guilds that are missing from a new READY without calling `events.left`. So any session that can't resume misses a removal from its gap: an invalid session, a bot process restart while the edge stays up, or a reconnect.

**On the proposed reconciliation**, a scan of stored guild ids per process for its shards (`(id >> 22) % shardCount`) that schedules deletion for the ones the guild state lacks: the direction is right, and the delayed REST check guards against mistakes. Points to settle in that task:

1. Do the in-process part in the READY handler: guilds previously known on that shard but missing from the new READY → `left`. That covers re-identify without a restart and costs nothing.
2. The startup scan needs every shard of the process to have had READY, which is enough without waiting for the GUILD_CREATEs. It should use the edge's shard count from the hello.
3. **First run:** `guilds` likely holds rows for every server the bot ever left before deletion existed. The first scan schedules all of them, followed by one REST check each. It needs batching and rate limiting (and a heads-up to the owner, since it carries out the privacy policy for old data in one go).
4. Which tables to scan: the ones `deleteAllData` covers with a guild id. `guilds` is required. `timed_events_at2` and `error_reports` age out anyway.

The pinned test (`t.bot.restart` with the removal in between) fits the restart case. Add a pin for the re-identify case with the fix.

## 5. Comments and migrations

`git diff -w c08b524...HEAD -- migrations` shows two comment lines and no code. Both new statements are right: `elements.ts` says an older render redraws, and `retention.ts` purges the leftover `games` rows. The other rewritten comments were checked against the code, and four were wrong (fixed, above).

Nits:

- A few rewritten comments were left as one long line plus a short one, because prettier doesn't rewrap comments: the `elements` migration, `log.ts`, `command.ts` `text`, `guilds.ts` `botOutranks`, `TimedEventsAt2.ts`.
- `parsePrefix` slices the content by the stored prefix's length after comparing lowercased strings. A prefix whose lowercase changes length (`İ`) could slice wrong. This was already so before the change, and the case is negligible.

Follow-up (not fixed, not pinned): `getThrottler` in `src/edge/gateway.ts` has the same cached-rejection pattern as `getShardCount`. A failed first `fetchGatewayInformation` would fail every later shard start until the edge restarts. It should get the same fix, and a test with a fake gateway endpoint.

## 6. Checks

All run in this container (Node 22, Postgres 16 started locally; CI uses Postgres 17):

| check                                                     | on                                       | result                                                                    |
| --------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------- |
| `npm test` (SQLite)                                       | `4255844f`                               | 125 files, 1191 passed, 1 skipped                                         |
| `TEST_PG_URL=… npm test`                                  | `4255844f`                               | 124 files passed, 1 skipped; 1192 tests passed                            |
| `npm test` (SQLite), twice more, to look for flakes       | review fixes before the merge            | both 1192 passed, 1 skipped: no flakes (edge and launcher tests included) |
| `TEST_PG_URL=… npm test`                                  | review fixes before the merge            | 1193 passed, 1 skipped                                                    |
| `npm test` (SQLite) and on Postgres                       | final head (with `08134a20`)             | 1193 passed / 1194 passed, 1 skipped each                                 |
| `npm run lint`, `npm run knip`, `npm run format:check`    | final head, and after each review commit | clean                                                                     |
| registration dump (`tests/harness/dump-registration.cjs`) | `c08b524` against the review head        | byte-identical (`cmp`)                                                    |
| `npm run website:build`                                   | `c08b524` against the final head         | `website/dist` byte-identical (`diff -r` empty); links OK, 252 pages      |
| `nix build .#default`                                     | review head before the merge             | builds                                                                    |
| VM test (`checks.vm`)                                     | none                                     | not run: no `/dev/kvm` here, and TCG emulation is too slow; left to CI    |
| launcher, by hand                                         | old and new `built/src/launcher.js`      | see section 1                                                             |

Each review commit was checked with lint, format and the tests it touches; the full suite ran on the states above.

## 7. The later commits (`5121ac5b`, `08134a20`): `Database.updateJson`

Reviewed after the brief and merged into this branch, which is now based on `08134a20`. `updateAutodelete` is now `updateJson("autodelete", { rules: [], nextID: 1 }, change)` and behaves exactly as before:

- the same transaction and `forUpdate()` (a row lock on Postgres; on SQLite the transaction holds the database);
- the same "no settings row" throw before anything is written;
- the same `tryParse` default;
- the same text written to the row, to the cache (`shouldCache.autodelete` is true) and to `_data`.

The column name is a code-defined `keyof JSONFields`, never user text. A stale instance (from before `forget`) writes the scratch object as `_set` does. The new concurrency test (five parallel `channeloptions` updates) passes on SQLite and Postgres.

Nit: when the field is empty, `tryParse` returns `defaultValue` itself, and `change` edits it in place. A future caller that passes a shared constant as the default would mutate that constant. Both callers pass a fresh literal. A line in the doc comment, or a `structuredClone`, would close it.

## Parallel branches

- **main** (`eb45de7a`, with D4.3 merged): this branch merges into it without conflicts, and the merged tree type-checks (`tsc -p .`, `tsc -p tests`).
- **D4.3** (`claude/cleanup-D4.3-review` before it was merged) and **D4.4** (`claude/cleanup-D4.4`) both merge into this branch without conflicts. The merged trees type-check (`tsc -p .`, `tsc -p tests`).
- D4.4 touches two of the same files, `tests/scenarios/dispatcher.test.ts` and `tests/unit/lib-text.test.ts`, in different hunks.
- Semantic overlap to watch:
    - D4.3's own snowflake-time helpers (`features/fun/snowflake.ts`, `features/channels/purge.ts`) could use `src/lib/snowflake.ts`.
    - The `escapeLikeOldRouter`/`ErrorStyle` renames were left for after D4.3.
    - D4.4 owns `nix/module.nix`'s and `config.example.json`'s description of `slashCommandServer`.
