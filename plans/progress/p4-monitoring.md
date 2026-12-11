# Phase 4: monitoring — progress report

Scope (plans/modernization.md, Phase 4): Prometheus metrics in the bot, exporters, Grafana
behind a key in Caddy, alerts, structured logs, runbook. The usage counters were already
done in Phase 3 (`usage_daily`, `src/usage.ts`) and are unchanged.

Everything is on `main`; the host config turns it on
(`interpunct.monitoring.enable = true` in `nix/hosts/interpunct/configuration.nix`).

## What was done

### Bot: `src/metrics.ts`

- Hand-written Prometheus text exposition (counters, gauges, one histogram type), **no new
  dependency** (prom-client would add three packages for what is ~300 lines).
- One HTTP listener per shard process on `127.0.0.1:(INTERPUNCT_METRICS_PORT + shard)`,
  `GET /metrics` only (everything else 404). Off without the env var (tests, dev). A busy
  port is logged and the bot runs on. Chosen over aggregation in the ShardingManager because
  the manager is going away in Phase 6 and per-target scrapes give `up{shard=…}` for free
  (the "shard down" alert).
- Metrics:
    - `interpunct_gateway_events_total{type}`, `interpunct_gateway_connection_events_total{event}`
      (ready/resumed/reconnecting/disconnected), `interpunct_gateway_ping_seconds`,
      `interpunct_gateway_ready`
    - `interpunct_rest_requests_total{method,route,status}` (route = template: ids → `:id`,
      webhook/interaction tokens → `:token`, reaction emoji → `:emoji`, unknown words →
      `:other`, from a fixed word list, so no token/id/emoji can become a label),
      `interpunct_rest_ratelimit_waits_total{scope}`
    - `interpunct_commands_total{kind,command,result}` (bumped from `usage.countResult`, same
      code-defined names as `usage_daily`), `interpunct_errors_total{source}` (from
      `reportError`), `interpunct_unhandled_rejections_total`
    - timed events: `…_queued_total{store}`, `…_memory_pending`, `…_finished_total{kind,result}`,
      `interpunct_timed_event_lag_seconds{store}` (histogram), `interpunct_timed_events_db_pending{state=pending|overdue}`
      (shard 0, one cheap count a minute on the existing partial index)
    - process: RSS, heap (used/total/external/array_buffers), CPU seconds, start time,
      event-loop lag quantiles since the previous scrape, event-loop utilization
    - `interpunct_proxy_refused_total{reason=route|mention}`: exported at 0 now; the Phase 6
      edge calls `proxyRefused()`.
- Guard rails: at most 2,000 series per metric (the rest is counted as `_other`); label
  values are validated (event types `[A-Z_]`, error sources, methods).
- **Hook points for session 1 (transport swap):** `gatewayEvent(t)`, `gatewayConnection(e)`,
  `setGatewayInfo(() => {ping, ready})`, `restResponse(method, path, status)`,
  `restRateLimited(global)`, `proxyRefused(reason)`, `startMetrics(offset)`. Today they're
  attached in `bot.ts` to discord.js (`raw`, `shard*`, `client.rest` `response`/`rateLimited`).

### Bot: `src/log.ts`

- `log.info/warn/error/debug(msg, fields)`: one line, `key=value` fields; errors print their
  message (stack on following lines for warn/error).
- Under systemd (`JOURNAL_STREAM` set) every line gets a syslog priority prefix (`<3>`…`<7>`,
  journald's `SyslogLevelPrefix`), so `journalctl -u interpunct -p warning` works, and the
  first line carries `shard=N` (the manager logs as `shard=manager`). Outside systemd the
  text is printed unchanged, so the tests' expectations on log lines didn't change.
- Converted: `index.ts`, `bot.ts`, `shardmanager.ts` (now also logs shard process exits),
  `report_error.ts`, `usage.ts`, `TimedEventsAt2.ts`, `SlashCommandManager.ts` (no longer dumps
  whole command objects), `NewRouter.ts`, `migrate.ts`, `db.ts`, `config.ts`, `Database.ts`,
  `editInterval.ts`, `speedrun.ts` (timings → debug). Removed per-move debug prints in
  checkers/papersoccer/ultimatetictactoe/goi. `guildCreate` now logs the guild id and member
  count instead of the guild's name.
- Not converted (left to avoid conflicts with sessions 4–6, who were editing these files):
  `Info.ts`, `fancylib.ts`, `fun.ts`, `ticket.ts`, `channelmanagement.ts`, `tictactoe.ts`,
  `fancyhmr.ts`, `DocsGen.ts`, and the `guildDelete` lines in `index.ts`. They still use
  `console.log`, which lands in the journal at the default priority (info). Mechanical follow-up.

### NixOS: `nix/monitoring.nix` (`interpunct.monitoring`), flake `nixosModules.monitoring`

- Prometheus (127.0.0.1:9090, 30 s scrape/eval, 30 days, max 2 GB), one scrape target per
  shard generated from `services.interpunct.totalShards`, node_exporter (with the systemd
  collector limited to the units the alerts use), postgres_exporter (peer auth as
  `postgres`), Alertmanager (127.0.0.1:9093, gossip port disabled), Grafana (127.0.0.1:3000).
- New module option `services.interpunct.metricsPort` (sets `INTERPUNCT_METRICS_PORT`);
  monitoring sets it to 9400.
- **Grafana gate in Caddy:** site `bot.interpunct.pfg.pw` (shared with agent access; keeps
  working when agent access is turned off; no DNS change), path `/grafana/`.
  `?key=KEY` → `Set-Cookie: interpunct_grafana=KEY; Path=/grafana; Max-Age=1y; HttpOnly;
Secure; SameSite=Lax` + 303 to `/grafana/` (request excluded from the access log with
  `log_skip`); cookie matches → `reverse_proxy` to Grafana; anything else → 404 from Caddy.
  The key comes from `EnvironmentFile=-/var/lib/interpunct-secrets/grafana-gate.env`
  (`INTERPUNCT_GRAFANA_KEY=…`), read with the runtime `{env.…}` placeholder in a CEL matcher
  that also requires ≥ 32 characters, so a missing/empty/short key closes the site.
  Grafana (owner decision, follow-up): **anonymous Viewer behind the gate**; the admin
  login (`/grafana/login`) is only for editing. Sign-up, API basic auth, Explore/edits for
  viewers, snapshots (local and external), public dashboards, plugin installs and
  preinstalls, gravatar, analytics/update checks and news are off. Admin password and secret
  key are generated on first start into root-only files and passed with `LoadCredential`.
- Alert delivery: Alertmanager's native Discord receiver with `webhook_url_file` from
  `LoadCredential` of `/var/lib/interpunct-secrets/alert-discord-webhook`; the unit has
  `ConditionPathExists` on it, so without the file it's skipped like the other optional
  secrets. healthchecks.io stays as the outside "box is down" check.
- Rules `nix/monitoring/alerts.yml` (18): ShardDown, ShardGatewayNotReady,
  GatewayReconnectLoop, CommandErrorRate, ErrorReportsHigh, RestRateLimited,
  RestInvalidRequests, EventLoopLag, ShardMemoryHigh, TimedEventsBacklog,
  ProxyRefusedRoute, ProxyRefusedMention, HostMemoryLow, HostSwapping, DiskSpaceLow,
  ServiceFailed, PostgresDown, ScrapeTargetDown. Critical inhibits warnings for the same shard.
- Dashboard `nix/monitoring/dashboards/interpunct.json` (provisioned, read-only in the UI):
  overview, gateway, commands, REST, processes, timed events, host and Postgres.
- `MemoryMax`: Prometheus 768M, Grafana 384M, Alertmanager/exporters 128M.

### Isolation for anonymous access (follow-up)

Everything Prometheus holds is treated as public to whoever has the key (a Viewer can send
any query through `/api/ds/query`); it holds no content and no user ids (see above).

- **Datasources:** only Prometheus. No Postgres datasource (none is needed; usage data
  stays in the database for SQL queries by the owner).
- **Prometheus:** admin and lifecycle APIs off (the defaults, tested); `--query.timeout=20s`,
  `--query.max-samples=5000000`, `--query.max-concurrency=4`, MemoryMax 768M.
- **grafana.service:** its own static user `grafana`; `ProtectSystem=strict` (write only to
  `/var/lib/grafana`), ProtectHome, PrivateTmp, PrivateDevices, NoNewPrivileges, ProtectProc,
  `ProcSubset=pid`, AF_INET/AF_INET6/AF_UNIX only, MemoryMax 384M. `InaccessiblePaths`: the
  secrets directory, `/var/lib/interpunct`, `/var/lib/private` (DynamicUser state: the
  bot's and Prometheus'), `/run/postgresql`, and the future edge/bot socket directories
  (`/run/interpunct`, `/run/interpunct-edge`). `IPAddressDeny=any` + `IPAddressAllow=localhost`.
- **Ports:** `IPAddressAllow` can't filter by port, so a firewall rule (iptables owner
  match) lets the `grafana` uid open new connections only to 127.0.0.1:9090. It can't reach
  the shards' metrics ports, the exporters, Alertmanager, Postgres or the internet.
- **Postgres:** Grafana's user has no role (peer auth refuses it) and can't see the socket.
  The postgres exporter no longer runs as the superuser: role `postgres-exporter` with only
  `pg_monitor`, `default_transaction_read_only`, `statement_timeout 10s`, connection limit 3
  (granted by `interpunct-pg-monitor-role.service`).
- Prometheus and the exporters also get `InaccessiblePaths` for the secrets and the bot's state.
- **Edge abuse limits:** Caddy caps request bodies at 1 MB and connections to Grafana at
  32 (`max_conns_per_host`). There's no per-client rate limit: stock Caddy has no rate
  limiter, and `caddy-ratelimit` is a third-party plugin that needs a custom Caddy build
  (`caddy.withPlugins`, a fixed-output Go module fetch). Not worth adding for a key-gated page;
  the Prometheus query limits bound the expensive part.

### RAM cost

About **0.4–0.5 GB** for the whole stack on this box: Prometheus ~150–300 MB (~5–10k
series: ~400–700 per shard plus node/postgres exporters), Grafana ~100–150 MB,
Alertmanager, node_exporter and postgres_exporter ~20–40 MB each. Per shard, the metrics
code adds well under 1 MB. Disk for 30 days: a few hundred MB.

## How it was tested

- `npm test` (all green), `npm run typecheck`, `npm run lint` (`--max-warnings 0`), `npm run knip`.
- New `tests/scenarios/metrics.test.ts`: real bot against the fake Discord with
  `INTERPUNCT_METRICS_PORT`; command/gateway/REST counters move, `gateway_ready` is 1, no
  snowflake, guild id or message content anywhere in the output, only `GET /metrics` served.
- New `tests/unit/metrics.test.ts`: route templating (ids, tokens, emoji), the series cap,
  log line formatting.
- `nix flake check --no-build` (all checks evaluate), and built: the alert rules check
  (`checks.monitoring-rules`: `promtool check rules` + `promtool test rules
nix/monitoring/alerts.test.yml`), Prometheus' checked config, Alertmanager's `amtool
check-config`, the Grafana/Caddy/exporter units. All dashboard queries parse (promtool).
- The generated Caddyfile (merged with agent access) run with Caddy 2.11.9 locally: no key
  file, empty key, short key, wrong key, wrong cookie → 404; key URL → 303 + cookie; cookie →
  upstream; tunnel path unaffected; the key never appears in the access log.
- VM tests (TCG; this container has no KVM): see "VM test results" below.

## VM test results

Run here under TCG emulation (no KVM in this container; `--option system-features "nixos-test kvm"`).

- **`checks.vm-monitoring` (new, `nix/tests/monitoring.nix`): passes.** Only Caddy and sshd
  listen on non-loopback addresses; Grafana's secrets are generated 0400 root; without the
  key file every `/grafana` request (no key, the right key, empty key/cookie) is 404; with
  it: no key / wrong key / wrong cookie → 404, the key URL → 303 with the exact cookie
  attributes, the cookie → Grafana `/api/health`; Grafana still requires its own login
  (API basic auth refused, session login works, the provisioned dashboard loads); the key
  is nowhere in `/var/log/caddy`; Prometheus loads the rules, scrapes node/postgres
  exporters and the systemd collector, and the (absent) shard targets read as down;
  Alertmanager is skipped without its webhook.
- After the anonymous-access follow-up, `checks.vm-monitoring` also checks (passes): with the
  key the dashboard loads without a login (`canSave`/`canEdit` false); creating a dashboard or
  datasource → 403; admin/user/org/service-account/snapshot APIs refused; the admin password
  over basic auth gives no admin; the login form still works and a session login is admin.
  Viewers can list datasources (Grafana allows it): only Prometheus, no secret fields.
  `systemd-analyze security grafana.service`: 1.2 OK. In Grafana's mount namespace as its
  user: the secrets dir, `/var/lib/private` and `/run/postgresql` are unreadable; it has no
  Postgres role; it can reach Prometheus but not node_exporter, postgres_exporter or the
  shard metrics port (other users can). Prometheus' admin and lifecycle APIs refuse. The
  exporter role is `pg_monitor`, not superuser, can read stats but not a table, and can't
  create one.
- That test caught one real leak, fixed before it shipped: a request carrying the key
  while the gate was closed (404 path, so `log_skip` didn't apply) was written to Caddy's
  access log. The site's log now runs through a filter that deletes the `key` query
  parameter from every logged URI.
- `checks.vm` (the bot's test, extended with: `/metrics` on 127.0.0.1:9400 shows
  `interpunct_gateway_ready 1` and the `ip!help` command, no token in it, port not public,
  journald PRIORITY set, `Ready shard=0`): **passes**, with the existing subtests
  (migrations, token isolation, hardening, heartbeat, backup + restore).

## What's left

- Phase 6 (session 1): re-attach the hooks to @discordjs/ws/rest, export
  `interpunct_proxy_refused_total` from the edge's REST proxy (call `proxyRefused`), give the
  edge its own metrics port and add it as a scrape job in `nix/monitoring.nix`; with several
  shards per process the scrape targets become per process (label `process` instead of
  `shard`; `ShardDown` then needs a per-shard gauge such as `interpunct_gateway_ready{shard}`).
- Convert the remaining `console.log` files listed above.
- Alertmanager has no outside dead-man's switch: if the box dies, healthchecks.io is the alert.

## Owner actions (after the next deploy)

1. Create `/var/lib/interpunct-secrets/grafana-gate.env` and restart Caddy (runbook,
   "Monitoring"); open `https://bot.interpunct.pfg.pw/grafana/?key=<key>` once per browser.
2. Create a Discord webhook in a private channel, put its URL in
   `/var/lib/interpunct-secrets/alert-discord-webhook`, `systemctl start alertmanager`.
3. Only to edit dashboards: log in at `/grafana/login` as `admin` with
   `/var/lib/interpunct-secrets/grafana-admin-password`. Viewing needs no login.
   No DNS change needed.
