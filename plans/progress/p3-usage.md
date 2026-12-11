# Progress: `claude/p3-usage` (feature-usage counters, ships with the Phase 3 deploy)

_2026-12-10._ Implements plans/modernization.md → Phase 4 "Feature-usage data for product
decisions" as the daily aggregate table, so data collects from the first day on the new
server. What is counted, the limitations and the SQL to read it: **`plans/usage-queries.md`**.

## Done

- **Migration** `20261210140000_usage_daily.js`: `usage_daily(day, shard, metric, key, count, guilds)`,
  primary key `(day, shard, metric, key)`. Works on SQLite and Postgres.
- **`src/usage.ts`**: in-memory aggregation; `countInvocation` / `countResult` / `countEvent`.
  Per (day, metric, key): a delta count and a `Set` of guild ids. Flush every 5 minutes
  (`setInterval(...).unref()`) as batched upserts (100 rows per statement):
  `count = stored + delta`, `guilds = greatest(stored, set size)` (SQLite: 2-argument `max`).
  On failure the deltas are kept for the next flush. Flushes are serialized. Past days are
  dropped from memory once written. Shard 0 deletes rows older than 400 days once a day.
- **Hook points**
    - `index.ts` `onMessage`: invocation kind from the matched prefix (`<@…` → `mention`,
      `ip!` → `prefix_default`, any other guild prefix → `prefix_custom`, no guild → `dm`).
      Built-in commands are counted at dispatch under their canonical name (aliases merged),
      and their result when the handler resolves. Prefix text that isn't a built-in command:
      `unknownCommandHandler` now returns `custom_command` / `docs_page` / `unknown`, which is
      what gets counted (never the typed name). Custom commands are also counted by type
      (`list`/`command`/`sendpanel`), unknown commands as `replied`/`not_replied`.
    - autodelete: a match (after include/exclude roles) counts `autodelete/<rule type>`;
      `prefix`/`textonly` matches and `{{DoNotDelete}}` bypasses also count as Message Content use.
    - `src/NewRouter.ts`: `CommandData.handler` now returns `Promise<UsageResult>`
      (`ok`/`error`/`denied`/`usage`) instead of `void`: `denied` for the router's permission
      checks and disabled fun, `usage` when the argument parser rejected the input, `error`
      when the command threw. Callers that ignored the return value are unaffected; it never rejects.
    - `src/SlashCommandManager.ts` `on_interaction`: `usageOf(interaction)` → kind + a name
      built only from names the code knows (slash route path incl. subcommands, context menu
      name, component handler id, else `unknown`); result from the handler's return value.
      Button handler errors now return `"error"` (after the same error reply as before).
      Autocomplete isn't counted.
    - Message Content features: `ticket.ts` (transcript copy per message, log generation),
      `fun.ts` (`randomword` round + correct guess), text commands with a prefix.
- **Shutdown**: `index.ts` handles SIGTERM/SIGINT in each shard: flush, then `process.exit(0)`
  (10 s cap; `TimeoutStopSec` is 30). The NixOS unit has `KillMode=control-group`, so systemd
  sends SIGTERM to the manager and every shard at once; the manager is unchanged (it dies at
  once; children don't exit on IPC disconnect, so each finishes its flush).
- **Tests** (`tests/scenarios/usage.test.ts`, flush every 1 s via
  `INTERPUNCT_USAGE_FLUSH_SECONDS`): kinds prefix_default / mention / prefix_custom / slash
  (incl. `/set prefix` subcommand) / component; results ok / denied; unknown commands;
  distinct guilds (4 uses in 2 guilds → count 4, guilds 2); custom command counted by type
  and its name not stored; autodelete by rule type; rolling 30-day rows; retention purge;
  the whole table contains no secret text and no guild/channel/user ids, metrics and keys
  match a whitelist pattern. `usage-shutdown.test.ts` (production 5-min interval): three
  commands write nothing, SIGTERM → exit code 0 and the rows are there.
- Harness: `bot.kill(signal)` sends a signal and waits for the exit without deleting the database.

## Decisions

1. **Shard in the primary key** so each shard owns its rows and can overwrite `guilds`
   with its exact Set size; readers sum over shards (a guild is on one shard).
2. **Restart mid-day:** `guilds = greatest(stored, current)`, a lower bound for that day
   (the ids from before the restart are gone). Counts stay exact.
3. **Rolling 30-day distinct guilds** for `kind`, `message_content` and `custom_command`
   only (cheap: one map entry per guild per key). Rows `<metric>_30d`, `count` = days of the
   window this process saw, so readers can tell a full window (`count = 30`) from a partial
   one after a restart. Merged with `greatest` on both columns. Per-command 30-day sets
   would cost more memory for little decision value; for those use max/sum of daily values.
4. **Results:** added `usage` (argument parsing failed) next to ok/error/denied; cheap
   and shows people struggling with text syntax. Commands that check permissions
   themselves and reply with an error count as `ok`.
5. **Extra kind `dm`** (text commands in DMs need no prefix, and DMs have content anyway).
   Modal submits count as `component` / `modal`.
6. **Retention 400 days**, so a month can be compared with the same month a year earlier.
   ~1–2 M rows/year at 10 shards.
7. The flush-interval env var `INTERPUNCT_USAGE_FLUSH_SECONDS` exists for tests; production
   doesn't set it. Nothing new is exposed on the network.
8. `logCommand()` lines are unchanged.

## Test status

- Full suite on SQLite: green 3× in a row (286 tests, 24 files). On Postgres 16 (`TEST_PG_URL`): 286/286 green.
- `npm run typecheck` clean; `npx eslint index.ts bot.ts src`: 0 errors, same warnings as before.
- The queries in `plans/usage-queries.md` were run against Postgres 16 with sample rows.

## Notes for merging

- Touches `index.ts` (imports, `unknownCommandHandler` return values, autodelete block,
  prefix → kind in `onMessage`, signal handlers after the activity interval),
  `src/NewRouter.ts` (`handleCommand` return values, `CommandData.handler` type),
  `src/SlashCommandManager.ts` (`usageOf`, `on_interaction`, two button error returns),
  `src/commands/ticket.ts`, `src/commands/fun.ts` (one import + one/two lines each),
  `tests/harness/bot.ts` (`kill`).
- New migration dated `20261210140000`; keep timestamp order if another branch adds one.
- No new dependencies; `nix/package.nix` copies `migrations/` and `built/` whole, so no
  change there.
- Phase 4 Prometheus metrics can later read the same calls in `src/usage.ts`.
