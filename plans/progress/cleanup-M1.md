# Cleanup M1: product and growth charts

Branch `claude/cleanup-M1`. Everything in `plans/modernization.md` "Monitoring: product and growth charts", as a second Grafana dashboard, "inter·punct usage" (50 panels), plus deploy annotations on both dashboards.

## What changed

**Edge** (`src/edge/`): it sees both ends of an interaction and every REST call, so it measures them; the command frameworks didn't change.

- `interactions.ts`: an INTERACTION_CREATE arriving on a shard starts a clock; the callback through the REST proxy stops it. `interpunct_edge_interaction_response_seconds{type,response}` (histogram up to Discord's answer to the callback) and `interpunct_edge_interactions_total{type,result}`: `ok`, `unknown_interaction` (10062: past the 3 s limit), `already_acknowledged`, `error`, `unanswered` (no callback in 15 minutes). Only ids and arrival times in memory, at most 15 minutes.
- `guilds.ts`: guilds per shard (and unavailable ones), joins, removals, outages, approximate members, with the same rules as `src/transport/guilds.ts`.
- REST latency per method and route template (`interpunct_edge_rest_duration_seconds`), refusals per route template, and the identify budget (`session_start_limit` from `GET /gateway/bot`, every 10 minutes and after shards connect).
- The review note: a member request's `payload.d` stays `unknown` until `manager.send`.

**Bot**:

- `src/stats.ts` (new): every 15 minutes the first bot process reads the database and exports gauges: today's `usage_daily` totals and distinct guilds (and the 30-day ones), guilds per configured feature, autodelete rules by type, rows per table (Postgres: `pg_class` estimate plus bytes), games used in the last day/week, new vs repeat error fingerprints today, pending guild data deletions. The same numbers, plus each process's guild count, go to the new `stats_daily` table (migration `20261211120000_stats_daily.js`), so the history is in the database backups too.
- `src/usage.ts`: new `usage_daily` rows `active any` (guilds with any command: the `kind` rows count a guild once per kind), `ticket opened|closed`, `member_message welcome|goodbye`; rolling 30-day counts also for those and autodelete. `countEvent` also bumps `interpunct_usage_events_total{metric,key}` for live charts.
- `src/metrics.ts`: retention counters (`interpunct_retention_deleted_total{data}`), guild data deletion results, a `kind` label on queued timed events (reminders set), series exported at 0 from the start, header comment fixed (it still described per-shard ports).

**Monitoring** (`nix/monitoring.nix`, `nix/monitoring/`):

- `recording.yml`: `interpunct:*` aggregates (no instance/process labels; counters as 5-minute rates).
- `prometheus-longterm` (127.0.0.1:9091): federates only `interpunct:*` from the main Prometheus every 5 minutes, keeps 2 years (1 GB cap), same query limits and a systemd sandbox. Second Grafana datasource; Grafana's egress rule allows exactly 9090 and 9091.
- node_exporter's textfile collector (`/var/lib/interpunct-metrics`): `interpunct_build_info{commit}` from the deploy's `current-rev` (a path unit), and `interpunct_{backup,heartbeat}_last_success_timestamp_seconds` written by those units after a successful run (`ExecStartPost`; 0 until the first).
- Alerts with promtool tests: identify budget below 25% (warning) / 5% (critical), no backup for 26 h, no heartbeat for 1 h.
- `plans/deploy-runbook.md` "Monitoring" describes all of it.

**Tests**: edge unit tests (`tests/edge/metrics.test.ts`), an edge scenario test (interactions on time and late, guilds, REST latency, budget, refusals by route), `tests/scenarios/stats.test.ts`, welcome/goodbye/active and ticket counts in the usage and ticket tests, and `tests/scenarios/monitoring.test.ts`: every metric the dashboards, recording rules and alerts name is exported, every long-term series they read is recorded, no metric uses the `job`/`instance` labels, and the VM fixture matches today's metrics. All pass on SQLite and Postgres.

## Decisions (and where I deviated from the guidance)

- **Long-term storage: a second Prometheus, not raised retention.** The guidance said to raise the main retention to a year. At ~10k series scraped every 30 s that's several GB a year (the main instance is capped at 2 GB). Federating a few hundred aggregates into a second instance costs a few hundred MB for two years, keeps the main instance's queries fast, and still needs no Postgres datasource, TCP listener or Grafana database credential (and keeps working on SQLite after Phase 7).
- **Guild counts come from the edge**, not from `src/transport/guilds.ts` summed per process: the edge sees the same events, also per shard, and this needed no change in the bot while B1 is rebuilding it. The bot's own count goes to `stats_daily`.
- **Heartbeat alert after 1 h, not ~26 h**: the heartbeat runs every minute, so 26 h would only catch a heartbeat dead for a day. The backup alert is at 26 h as asked; it also fires while backups aren't configured yet (no `restic-password`), on purpose.
- **Unknown commands**: counted, but what people typed is never recorded (privacy notes), so the "what people type" chart isn't there.
- **Games started/finished per type, abandoned games, median length**: not done. They need a hook in the game code (`src/commands/fun/buttongames/tictactoe.ts`), which the button-game port (B2) rewrites; the dashboard shows boards used per day/week, boards purged by retention and button presses per handler. A follow-up for B2.

## Found

- `interpunct_retention_deleted_total` first had a `job` label, which Prometheus renames to `exported_job` (the dashboard queries matched nothing); found by running the dashboards against a real Prometheus. The monitoring test now rejects `job`/`instance` labels.

## Files outside this task's list (one-line call sites)

`index.ts` (the `startStats` call; `runEvent` takes which message it sends, for the welcome/goodbye count), `src/commands/ticket.ts` (opened/closed counts), `src/retention.ts`, `src/guildDeletion.ts`, `src/fancy/lib/report_error.ts`, `src/fancy/lib/TimedEventsAt2.ts` (counter calls), `flake.nix` (the rules check covers `recording.yml`), `plans/modernization.md` (section marked done), tests: `tests/scenarios/{edge,usage,tickets}.test.ts`. The usage test's list of allowed metric names gains the new metrics (new rows, not a change to existing ones).

## Verification

- `npm test`, `npm run lint`, `npm run knip`, `npm run format:check` pass; the suite also passes on Postgres (17, local).
- `nix build .#checks.x86_64-linux.monitoring-rules` and `.#checks.x86_64-linux.host` pass.
- No `/dev/kvm` here, so I ran `nix build .#checks.x86_64-linux.vm-monitoring` under TCG emulation (`--option system-features "nixos-test kvm"`): **it passes**, every subtest, including "every usage panel returns data through Grafana" (all 50 panels and the deploy annotation, on both Prometheus instances, as the anonymous Viewer through Caddy) and the egress check for port 9091. Two earlier runs failed and were fixed: an invalid PromQL selector in the test itself, and one panel whose `[$__interval]` window followed the query step (now a fixed `[1h]`). Before that I also ran the same pieces outside a VM: both Prometheus instances (real rules, federation) with the fixture servers, and Grafana 13.3.2 with the provisioned dashboards.

## What the owner must do

Nothing before deploying: the migration runs with the deploy, the new units start by themselves, and the long-term Prometheus starts empty (its history builds up from then on; older usage stays in `usage_daily`). After deploying, open "inter·punct usage" in Grafana. If backups aren't set up yet, `BackupStale` fires until they are.

## Left

- Games per type (above), for B2.
- `plans/usage-queries.md` could get `stats_daily` example queries.
- CI doesn't run the VM tests; re-running `nix build .#checks.x86_64-linux.vm-monitoring` on a machine with KVM after merging is cheap (about 8 minutes here under emulation).
