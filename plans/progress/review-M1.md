# Review of cleanup M1 (product and growth charts)

Branch reviewed: `claude/cleanup-M1` at `bc111ec`, against `origin/main`. Review branch: `claude/cleanup-M1-review`.

## Verdict: BETTER

No must-fix items. The work does what `plans/modernization.md` asks for. The privacy rules hold (no ids or content in labels, and every family has a bounded series count). Tests cover the new behaviour, and every check passes on SQLite and on Postgres. The deviations from the guidance are explained, and I agree with them: a second Prometheus instead of raising the main one's retention, guild counts from the edge, and a heartbeat alert after 1 h.

## What I ran

| check                                                                              | result                                                                                                                                                                      |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test` (SQLite)                                                                | 45 files, 457 tests pass                                                                                                                                                    |
| `TEST_PG_URL=… vitest run` (Postgres 16)                                           | 45 files, 457 tests pass                                                                                                                                                    |
| `npm run lint`, `npm run knip`, `npm run format:check`                             | pass                                                                                                                                                                        |
| `nix flake check --no-build`                                                       | all outputs evaluate                                                                                                                                                        |
| `nix build .#checks.x86_64-linux.monitoring-rules`                                 | 25 alert and 15 recording rules parse; `alerts.test.yml` and `recording.test.yml` pass                                                                                      |
| `nix build .#checks.x86_64-linux.host`                                             | builds                                                                                                                                                                      |
| `nix build .#checks.x86_64-linux.vm-monitoring` (TCG, no KVM)                      | passes in about 5.5 min: every subtest, including "every usage panel returns data through Grafana" (50 panels, 0 queries without data once the counters have a few scrapes) |
| `stats_daily` migration: latest, upsert, down, up, on SQLite and Postgres          | works; down drops the table, up recreates it                                                                                                                                |
| stats queries on Postgres with 300k `guilds` rows and 2M `games` rows              | see 3 below                                                                                                                                                                 |
| dashboard label selectors checked against the VM fixture (a script, not committed) | all panel selectors match fixture series                                                                                                                                    |

I didn't run every intermediate commit through the checks; I ran the branch head.

## Findings

### 1. Privacy and cardinality: OK

- Edge labels are `shard`, `type`/`response`/`result` (fixed maps in `interactions.ts`), `event` (3 values), and `method`/`route` taken from the matched allowlist route. A refused unmatched path is labelled `_unmatched`, never its own path. `Family` and `Histogram` cap each family at 500 series. Guild ids and member counts stay in memory, and no id appears in a label.
- Bot: `interpunct_usage_events_total{metric,key}` keys are the same code-defined keys `usage_daily` already stores (sliced to 64 characters, with the 2000-series cap). `src/stats.ts` labels are fixed feature, table and window names. An autodelete rule type goes through `/^[a-z_]{1,20}$/` and becomes `_other` otherwise. `timedEventQueued` validates `kind`. The retention and deletion counters use fixed enums.
- `interpunct_build_info{commit}` has one series per deploy (12 hex characters, validated in the unit). That stays small even over 2 years in the long-term instance.
- The monitoring test rejects 17–20-digit numbers in the scrapes and fixture, and also rejects `job`/`instance` labels.

### 2. Edge: OK, with nits

- Interaction tracking is correct. The clock starts before the dispatch is forwarded to the bot and stops after Discord answers the callback. Error codes 10062 and 40060 are classified, and the sweep relies on insertion order, which works because arrival times only increase. There is a 20k pending cap and a 15-minute sweep.
- Hot-path cost: every dispatch now does one `switch` on `t` (plus a map lookup for member add/remove), and each REST call does one histogram observe (10 buckets). That is negligible.
- REST and rate limits: one extra `GET /gateway/bot` every 10 minutes and one after shards connect, through `@discordjs/rest` with its own rate limiting. There is no other new REST traffic.
- Nit: a callback the policy refuses (for example over a mention) is never passed to `responded`, so it shows up 15 minutes later as `unanswered` rather than as a refusal. The refusal is counted anyway under `interpunct_edge_refused_requests_total`.
- Nit: `createGatewayRelay` registers an `onRender` collector and two `setInterval`s that `close` never removes. That's harmless in production (one relay per process). In a process that creates several relays, as unit tests could, the last relay's guild counts win.

### 3. `src/stats.ts` and `stats_daily`: OK. One recommendation

- `usage_daily` is read by its primary-key prefix (`day`). `games` uses `idx_games_last_used`: 4–25 ms with 2M rows. Table sizes come from `pg_class.reltuples` plus `pg_total_relation_size`, which is cheap. Only a table that was never analyzed gets a `count(*)`. Error fingerprints group the whole `error_reports` table, which is small because it keeps 30 days, deduplicated per guild.
- **Recommendation (not blocking):** `configured()` selects 9 columns, including JSON, from **every** `guilds` row every 15 minutes on process 0. With 300k rows that took about 250–300 ms and briefly added about 70 MB of heap. `Database.ts` inserts a `guilds` row for each guild whose settings are read, so most rows are defaults (`prefix = 'ip!'`, NULL JSON). A `WHERE prefix <> 'ip!' OR autodelete IS NOT NULL OR ticket IS NOT NULL OR …` would still scan the table but would fetch only configured guilds. Worth doing if production's `guilds` table is large.
- The migration works on both databases, and the upsert (`onConflict().merge()`) works on both. `down` drops the table. Postgres returns `bigInteger` values as strings, but nothing reads them back in code.
- The gauges are cleared and refilled synchronously, so a scrape never sees them half-empty. A failed read leaves the previous values in place and logs a warning.

### 4. Nix: OK

- `prometheus-longterm` federates only `{__name__=~"interpunct:.+"}` with `honor_labels`, and the VM test asserts that nothing else arrives. It has the same query limits and sandbox as the main instance, `IPAddressAllow=localhost`, a 1 GB size cap and `lookback-delta=15m` for the 5-minute samples. My estimate is a few hundred series; the `command` keys of `interpunct:usage_today` and `interpunct:usage_guilds` are the largest share. That fits well inside 1 GB for 2 years.
- Grafana's egress rule now uses `multiport` for 9090 and 9091. The VM test checks that 9091 is reachable and that 9399, 9400, 9100 and 9187 are refused.
- Textfile metrics are written atomically (`.tmp` then `mv`). The `+ExecStartPost` writes only after a successful oneshot run, and both units are `Type=oneshot`. The tmpfiles `f` rule seeds 0 only when the file is missing. `interpunct-build-info` refuses anything that isn't a hex hash.
- **Doc fix (committed on the review branch):** the backup timestamp starts at 0, so `BackupStale` fires 10 minutes after the first deploy **even when backups are configured**, until the first nightly run. The M1 report says it fires only while backups aren't set up. The runbook now says so, and how to clear it.
- Note: the heartbeat unit also succeeds when it reports `/fail` to the uptime monitor, so `interpunct_heartbeat_last_success_timestamp_seconds` means "a heartbeat was sent", not "the bot was healthy". That matches the alert's comment: the external monitor catches an unhealthy bot.
- Nit: `interpunct:build_info` is recorded but no long-term panel or annotation reads it.

### 5. Dashboards and `tests/scenarios/monitoring.test.ts`: OK, but the test checks less than it claims

- Every panel's datasource matches its query: long-term panels read only `interpunct:*` series. There are no collapsed rows, so the test's top-level `panels` walk covers every panel.
- The test checks **metric names**. Every `interpunct_*` name in the dashboards, recording rules and alerts must be exported, and every `interpunct:*` name a dashboard reads must be recorded. It does **not** check label names or values: `{metric="ticket",key="opened"}`, `event="joined"`, `kind="send_pm"`, `data="games"` and so on. It also ignores non-`interpunct` metrics such as `pg_database_size_bytes`. A typo in a label value would pass CI and be caught only by the VM test, which CI doesn't run. I checked the selectors against the fixture with a script, and they all match today. The only unmatched ones are `response=~"deferred_.*"` (guarded by `or vector(0)`) and alert selectors for events that the fixture doesn't contain. **Suggested follow-up:** move that selector check into `monitoring.test.ts`.

### 6. Edits outside M1's files: OK

- `index.ts`: `startStats` call. `runEvent` takes `"welcome" | "goodbye"` and counts only after the message is sent.
- `src/commands/ticket.ts`: counts `opened` after the channel is created and `closed` only when the delete succeeded.
- `src/retention.ts`, `src/guildDeletion.ts`, `src/fancy/lib/report_error.ts`, `src/fancy/lib/TimedEventsAt2.ts`: counter calls only. `purgeOldErrorReports` still returns the same count.
- `flake.nix`: the rules check copies `*.yml` and covers `recording.yml`.
- Tests: the edge and tickets tests gain new assertions. The usage test's allowed-metric regex gains the new metric names; existing expectations don't change.
- `src/edge/gateway.ts`: the member-request typing change (`unknown` until `manager.send`) is type-only.

## Commits on the review branch

- `539b33a` Runbook: BackupStale fires on the first deploy until a backup has run (docs only).
