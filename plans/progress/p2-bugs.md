# Progress: `claude/p2-bugs` (Phase 2c bugs, 2b.2, 2b.3, timed-events maintenance)

_2026-12-10._ Full suite: 267 tests, green in 6 consecutive full runs. The new `misc` docs-link test and `timed-events.test.ts` account for +4 tests; the rest are flips of existing pinned tests.

## Done

### 2c: user-facing bugs (each flips a pinned `KNOWN BUG:`/`NOISY:` test or adds one)

| Bug | Fix | Test |
|---|---|---|
| `/set prefix` lost without a `guilds` row | `Database._set` is now an upsert: UPDATE, and if 0 rows were updated, create the row (via `getOrLoadData`, which already handles concurrent inserts) and UPDATE again. All `_set` callers go through it; no other code writes `guilds` directly | slash-commands |
| `speedrun disable` crash | `disableSpeedrun` sets `null` (knex refused an update of `undefined`). It now also replies "Speedrun commands disabled." (it had no reply at all) | speedrun |
| `createticketbtn` button had no handler | `CREATETICKET` handler in `ticket.ts`: sends a deferred ephemeral reply, opens a ticket with the same `createTicket()` as the 📬 reaction, then edits the reply to "Your ticket: #channel". A second click points at the existing ticket (the reaction's "doublejoin" path). If tickets aren't set up it gives an ephemeral error. `createTicket` now takes an emoji (the button path uses 📬) and returns the channel. Reaction path unchanged | tickets (2 tests) |
| TTT / circle game "not your turn" unreachable | checked `state.players.X/O` instead of `JSON.stringify(state.player)` | buttons-panels, button-games |
| inert panel buttons → "Unsupported button kind" | `NONE` handler replies with a type 6 deferred update (nothing visible changes) | buttons-panels |
| "A, B, or C" in and-lists | `humanizelist` uses its `joiner` (it hard-coded "or") | quickrank |
| prefix hint drops the space | the hint adds a space when the prefix ends in a letter or digit (`hey bot test`) | settings |
| `set show unknowncommand` hint | → `set showunknowncommand` | settings |
| missing docs pages linked from errors | added error pages: `/errors/pms`, `/errors/autoban/no-words`, `/errors/quickrank/{invalid-member, invalid-sub-time, deleted-role, name/comma-not-allowed}`; renamed the two `…/already/used/todo` paths to `/errors/quickrank/{name,emoji}-already-used` and added pages for them | quickrank, settings, plus a new `misc` test that scans `src` for every `.docs("…")` path and checks `ip!help <path>` finds it |
| `/spoiler` generic error on unsniffable files | fancylib passes `contentType` on uploaded files (`MessageAttachment.content_type`, defaulting to `application/octet-stream`), so `@discordjs/rest` doesn't run `file-type` on them (it throws on truncated files); `/spoiler` passes the original attachment's content type | slash-commands |
| trivia: non-zero opentdb code → internal error (NOISY) | user-facing "Couldn't get a trivia question right now. Try again in a few seconds."; nothing is logged to `errors` | reaction-games |

### 2b.2: webhook / role-rule autodelete crash
`index.ts`: the role rule and `apply_roles` checks use `msg.member?.…` (webhook messages have no member; they have no roles, so a role rule never matches them). The pinned test now checks that the channel rule after the role rule still deletes the webhook message and nothing is logged. The fake already had `webhookSends`.

### 2b.3: memory
- `bot.ts`: `makeCache: Options.cacheWithLimits(...)` with `MessageManager: 50` per channel (default 200) and 0 for presences, voice states, stickers, invites, bans, scheduled events, stage instances, thread members, automod rules and application commands (nothing reads them). `sweepers.messages`: lifetime 1 h, every 15 min (reactions on swept messages still arrive as partials).
- **Kept at defaults on purpose:** guilds, channels, roles, emojis, users, reactions (tickets read `rxn.users.cache` after a fetch) and **members**. Several features read members from the cache (`ip!rank` resolves the target with `members.resolve`, `fun.ts:715` uses `resolve(...)!`, the quickrank reaction handler resolves the reactor, the member-count stats fetch all members and compare `cache.size` with `memberCount`). Capping members would break those. A follow-up could make those call sites `fetch()` and then cap or sweep members; that's the next-biggest cache.
- removed `client.on("debug", console.log)` (`index.ts`).
- `words.json` (5.8 MB, ~25 MB of heap) is loaded the first time `randomword` runs.

### Timed events
- Migration `20261210130000_timed_events_pending_index.js`: `CREATE INDEX IF NOT EXISTS idx_timed_events_at2_pending ON timed_events_at2 (time) WHERE completed = false` (tested on SQLite via the suite and on a local Postgres 16: `updateNextEvent`'s query uses it).
- `TimedEventsAt2.ts`: `purgeCompletedEvents()` deletes completed rows whose `time` is more than 7 days ago, 5000 rows per batch. It runs 5 min after ready, then hourly, on shard 0 only (the table is shared). Tested in `tests/scenarios/timed-events.test.ts` (timers 60× faster).
- A one-off maintenance script for the old database (since deleted), run step by step in psql: (1) `CREATE INDEX CONCURRENTLY` of the same index; (2) batched purge of completed rows older than 7 days, with a shell loop to repeat it, then `VACUUM ANALYZE`; (3) `errors` reclaim: binary-search the primary key for the first id of the last 3 days (`time` has no index, and a full scan of a large table is slow), copy that range into `errors_new (LIKE errors INCLUDING ALL)` without locking, then in one short transaction: `LOCK … IN EXCLUSIVE MODE`, copy the rows logged since, move the `errors_id_seq` ownership, swap names. Then drop the old table and rename the pkey. **Ran the whole script end-to-end on a local Postgres 16** with synthetic data (200k errors, 50k timed events): it keeps exactly the last 3 days, ids keep counting from the same sequence, and the purge loop stops at 0.

### Shard manager
`src/shardmanager.ts`: `totalShards: "auto"`, `cleanLogs()` removed.

### Two flaky tests fixed along the way
- `randomword` attached its `collect` listener only after `await sendTyping()`. A guess that arrived before the typing request returned was collected with no listener and lost (a real bug, rare in practice). Under full-suite load the tests hit this 1 run in 3 or 4 once the timing shifted. Fix: send typing after attaching the listeners.
- `tests/harness/bot.ts` now also waits for "Slash commands up to date!" (or "Not updating slash commands") after `Ready`. Registration's REST calls were sometimes landing in the first test's window (`text-commands` "ignores ordinary messages and other bots").

## Not done / left for others
- The three TEat2/crosspost NOISY tests I had left for the security session were resolved by `claude/p2-security` (now in main). After merging main, no `KNOWN BUG:`/`NOISY:` tests remain outside `security.test.ts`.
- `console.log(interaction)` on every component interaction (`SlashCommandManager.ts:204`) logs user data; that's 2a.5 logging hygiene, so I didn't touch it.

## Decisions for the owner
1. **`totalShards: "auto"` may double the process count.** Discord recommends about 1 shard per 1000 guilds, and `ShardingManager` runs one Node process per shard, so memory grows with the shard count. Consider pinning a number or running several shards per process. I made the change as asked; revisit before the deploy.
2. `speedrun disable` now replies "Speedrun commands disabled." (it used to reply nothing, then crash).

## Notes for merging
- Files also likely touched by other branches: `index.ts` (2 small hunks: the role-rule `?.` and removing the `debug` listener), `messages.ts` (`humanizelist` and two hint strings), `src/fancy/fancylib.ts` (the `MessageAttachment` type plus one `contentType` line in `sendCommandResponse`), `tests/harness/bot.ts` (one wait added after `Ready`).
- `src/shardmanager.ts` no longer imports `fs`/`path` (cleanLogs is gone). The build session also had "remove cleanLogs" in 2d, so expect a trivial conflict there.
- The new migration's file name is dated 2026-12-10; if another branch adds a migration, keep the order by timestamp.

## Merge of main (p2-security, 5b50f9c) into this branch
- Conflicts: `bot.ts` (kept both: `allowedMentions` default and `makeCache`/`sweepers`) and `src/shardmanager.ts` (kept `totalShards: "auto"` and the `--disable-proto=delete` execArgv).
- `reportError`'s context is now typed, so the purge reports `{kind: "purge"}`.
- Migration renamed to `20261210130000_timed_events_pending_index.js`: it had the same timestamp as main's `20261210120000_error_reports.js`. Neither had been released, so renaming is safe.
- `error-reports.test.ts` "message content never reaches the database" used the webhook role-rule crash (fixed here) as its MessageCreate error. It now sends `ip!crash <secret>` as well, and checks that the webhook message creates no reports and the secret appears nowhere. The check on MessageCreate's context shape is gone because this branch has no other MessageCreate crash; re-add it if one turns up.
- 274 tests, green in 3 consecutive full runs.

## Merge of main (p2-build, 41ba5e0) into this branch
- Conflicts: `randomword` (both branches fixed the same collector race; kept main's version), `tests/harness/bot.ts` (both added the wait for slash-command registration; kept mine, which also accepts "Not updating slash commands"), and the `/spoiler` test (the @discordjs/rest 2 upgrade fixed it too; the test keeps both branches' assertions; fancylib still passes the content type, so nothing is sniffed).
- **Postgres flakes around new guild settings rows (reported by p2-build), fixed:**
  - `Database.getOrLoadData` raced when several handlers loaded a new guild at once: two inserts, then "duplicate key", then "no db entry was found". It now does `insert … onConflict("id").ignore().returning("*")` and reads the row back if another handler created it. The old in-memory lock is gone. As a side effect `_data` is now the real row; it used to be the insert result. (ON CONFLICT needs Postgres 9.5+, fine for the Nix deploy on 16/17; this code isn't deployed to the 9.2 box.)
  - Replies sometimes showed the `@inter·punct ` placeholder prefix: `Info`'s constructor loads the prefix asynchronously. `onMessage` already awaits `getPrefix()` to match the command, so it now also assigns `info.prefix`.
  - Result with `TEST_PG_URL` (local Postgres 16): 8 failures, the same 8 in 2 runs (main: 12, varying between runs). All 8 also fail on main and are test/schema dialect issues, not settings-row creation: `games.id` is `integer` but the code stores larger ids (battleship, connect4, panel editor ×2, tic tac toe); tests that expect SQLite's `0` for a boolean (`/remindme` 10+ days) or a JSON string (tickets `ping`, which pg returns already parsed); the security prototype snapshot. Those belong with the build/test-fidelity work.
- The `timed-events` index test now also works on Postgres (it reads `pg_indexes` when `TEST_PG_URL` is set).
- SQLite: 274 tests, green in 4 consecutive full runs after the merge.
