# interpunctbot modernization plan

_Written 2026-12-09, reprioritised 2026-12-10. Living document: update it as phases finish._

**Status (2026-12-11):** Phases 1–6 and 8 are done, and the repository-wide cleanup that finished Phase 8 is done (`plans/cleanup.md`: its queue, the follow-ups it found, and a report per task in `plans/progress/`). Open: Phase 5's DG markup → Markdown and recorded examples in `/help`, Phase 7 (SQLite + Litestream), Phase 9 (Roc), "Tickets on private threads", the rest of "Buttons over reactions", and the deferred sections. Sections below that describe the code before the cleanup (paths under `src/commands/`, `src/fancy/`, `index.ts`, `bot.ts`) are the record of what was planned; the code now has the layout in `README.md`.

**Priority order:** test suite → security & stability fixes → Nix deploy, then monitoring, docs, the transport swap and the rest.

## Starting point

What the code and the old deployment looked like before this work:

- A hand-managed server on an end-of-life OS with an old Postgres and Node 16/17, no
  reproducible build, no automated deploys and no regular backups.
- One Node process per shard via discord.js's `ShardingManager`, each with full discord.js
  caches: memory-bound, not CPU-bound.
- The `errors` table was append-only, with no dedupe and no retention, and stored message
  content in `context`; by far the largest table.
- `timed_events_at2` never deleted completed rows, and events due in under 10 days were kept
  in memory only (`TimedEventsAt2.ts`) and lost on restart (both fixed: 7-day purge,
  durable timed events).
- The user data itself (`guilds`, `games`, `panels`, …) is small.
- Most logged errors were expected Discord responses (Unknown Message for an autodelete
  target that was already gone, Missing Permissions after a rule lost its permission,
  Unknown Channel) plus one real bug: a webhook message with a role autodelete rule
  (`index.ts`, `msg.member` is null for webhooks).

## Principles

- **Nothing gets deleted unless it's actually broken or dead.** Every feature in use is ported, not cut. "Dead" means unreachable code, not unpopular features.
- **Pin behaviour before changing it.** Scenario tests capture what the bot does today. A behaviour change shows up as a deliberate test diff.
- **One risky change at a time.** Move servers without changing behaviour. Change the database engine without changing servers.
- **Every phase leaves production in a working, rollback-able state.**
- **Assume the bot process can be compromised.** Leaking the token has to need a second, separate exploit (see "Token isolation").

## Next up (outside the phase order)

### Durable timed events: autodelete and reminders survive restarts (done 2026-12-10)

**Done** in commit 7778f7b (report: `plans/progress/p-timed-events.md`). As designed below, with these decisions: one scheduler on shard 0 (`initializeTimedEvents({scheduler})`, no discord.js use; the bot service after Phase 6); it sleeps until the next known due time, at most 30 s, so rows other shards insert are seen before they are due; batches of 500, 10 at a time; successes and "already gone" results are deleted right after their batch (one statement), errors keep their row (status `ERROR`) for the 7-day purge; overdue events after downtime all run, oldest first, and a reminder more than 5 minutes late gets a "Sent late" line; no new index (the Phase 2 partial index serves the claim, the next-time lookup and the gauge). Follow-ups (same report): error-report fingerprints include the route/kind (69a529e); autodelete rules pause per channel when the bot keeps lacking Manage Messages and resume by themselves (d8ab7bb). Session 4's delayed guild-data deletion has its own durable table (`guild_deletions`), not `queueEvent`. Watch `interpunct_timed_event_lag_seconds{store="db"}` and `interpunct_timed_events_db_pending`: the `db` share of `…_queued_total` is much larger than before (most autodeletes are ≥ 60 s).

The original design:

**Problem.** `queueEvent` (`src/fancy/lib/TimedEventsAt2.ts`) keeps every event due in under **10 days** in a `setTimeout` only. A restart or deploy drops them: a 1-day autodelete never happens, a `remindme` for tomorrow never arrives. The 10-day threshold was a workaround for the old scheduler's cost, not a design choice:

- every insert triggers `updateNextEvent`, a query with a `whereIn` of every guild on the shard just to find the next event,
- due events are claimed and run **one per query**, so a burst of autodeletes means a burst of round trips,
- cancellation is an in-memory `Set` that only grows (`canceled_events`),
- before Phase 2 the table had no index for pending rows and kept millions of completed ones (both fixed: partial index on `time where completed = false`, 7-day purge).

**Goal.** Every event due in **≥ 60 s** is stored and survives restarts; under 60 s stays in memory (losing a few seconds of autodeletes on a restart is fine). Overhead stays small at high volume (many autodeletes a minute).

**Design.**

- **Insert = one row, no query.** Keep the process's next wake-up time in memory; an insert only re-arms the timer if the new event is earlier. No "find the next event" query per insert.
- **One scheduler, batched claims.** A single loop wakes at the next known due time (and at least every ~30 s as a safety net), then claims everything due in one statement and runs it:
  `UPDATE timed_events_at2 SET completed = true, status = 'LOAD', started_at_time = … WHERE id IN (SELECT id … WHERE completed = false AND time <= now ORDER BY time LIMIT 500) RETURNING *` (Postgres, and SQLite ≥ 3.35 for Phase 7). Claim-then-run keeps today's at-most-once semantics. Run the batch with bounded concurrency so REST rate limits are respected.
- **No per-guild filter.** The events only make REST calls (delete a message, send a DM), which work from any shard. So one scheduler owns the whole table (shard 0 today, like the purge; the bot service after Phase 6) and the `whereIn(all guilds)` goes away. If per-shard ownership is ever needed, add a stored `shard` column rather than a guild list.
- **Cancellation in the database only.** `cancelAllEventsForSearch` already marks rows `CANCELED`; the claim query skips them. Drop the growing `Set` (keep it only for the in-memory < 60 s events, and clear entries when they fire).
- **Keep the table small.** Successful events can be deleted right after they run (or keep the 7-day purge for diagnostics); failures keep their row for the purge window.
- **Backlog after downtime.** On start, overdue events run in batches like any others. Decide a cut-off for stale reminders (e.g. still send, marked late), and whether very old autodeletes still run (Discord allows deleting old messages one by one, so yes by default).
- **Tests.** A 1-day autodelete and a 1-day `remindme` survive a bot restart in the harness (`timerScale` + restart against the same database); a burst of 1,000 due events is claimed in a few queries (count queries in the test); cancel before due; Postgres and SQLite in CI. Metrics already exist (`timedEvent*` in `src/metrics.ts`): watch queue depth and lag after the deploy.
- **Coordination.** Phase 6 replaces `client.guilds.cache` (used by `updateNextEvent` today); this change removes that use, so it can land before or after Phase 6.

Replaces the Phase 8 bullet "bring the TimedEvents in-memory threshold back down" and the "TimedEventsAt2 in-memory/DB split" item under "Repo cleanup", which assumed it had to wait for SQLite.

### Code quality

See "Code quality" below (after "Repo cleanup & code reduction"). Start once the current parallel work (Phases 4–6, the deploy workflow, the interaction fixes, the eslint/knip cleanup) has landed, because formatting and file moves conflict with everything.

## Phases

### Phase 1: test harness (done)

- A fake Discord (REST + gateway) in `tests/harness/`. The real bot runs as a child process against it with a fresh SQLite database. Third-party HTTP (pastebin, speedrun.com, opentdb, s.pfg.pw, …) is stubbed, including `undici`/global `fetch` (discord.js uses it to download URL attachments), and any other network access is blocked. See `tests/README.md`.
- **Status (2026-12-10, after Phases 2–3): 278 tests in 23 files, ~40 s on 4 cores. CI runs them on SQLite and on Postgres 17** (production's engine). Covered: boot (intents, presence, slash-command sync), text commands and prefixes, autodelete (text + slash), welcome/goodbye, autoban, channel management (purge, slowmode, send, pinbottom), custom commands and pastebin quote lists, settings, emoji restrictions, quickrank/rank/reaction ranking (incl. the 60 s confirm timeout and multi-emoji ranks), tickets (setup → open → transcripts → close → delete, servers with the old logs config, autoclose, 📝 self-assign), slash-command guards, autopublish, remindme (in-memory + DB path), spoiler, diagnose, every button game (tic tac toe, connect4, checkers, ultimate/infinite tic tac toe, paper soccer, circle game, calculator, battleship setup, goi), grantrolebtn, panel editor, trivia, spyfall, speedrun.com commands, message tools (sendmsg/updatemsg/editmsg/viewmsgsource, vote2), vote (incl. 60 s end), randomword, inspirobot, members/userinfo/stats, misc/fun commands, DMs, the security-audit findings (`security.test.ts`), error reports, data deletion when the bot leaves a server, and running from a foreign working directory with production-style config and credentials (`deploy.test.ts`).
- Minute-long in-bot timers are tested with `useBot({ timerScale })`, which divides the bot's timers of ≥ 1 s (global and `node:timers`) by the scale (`tests/harness/fast-timers.cjs`).
- Every text command has at least one test except: `load` (30 s of message edits, no logic), `warn eventually`, and the bot-owner-only `restart`, `setautodeletelimit`. Slash-command variants are only tested where they behave differently from the text command.
- Known-bad behaviour is pinned as `KNOWN BUG:` / `NOISY:` tests. All 21 were fixed in Phase 2; none remain. New ones go here as they are found.
- CI: `.github/workflows/test.yml` on pushes to `main` and pull requests: the suite on SQLite and on Postgres 17, type-check (bot, tests, tools), eslint, `npm audit`, knip (advisory). The harness fails any test where the bot would ping @everyone/@here/a role without `t.discord.allowPings()`, and runs the bot with `--disable-proto=delete`.
- Fake-Discord gap to fix when it matters: the fake refuses a role at the _same_ position as the bot's highest role (real Discord does too, but the bot's own check allows it). `@original` edits after a type 4/5 response aren't stored as a message.

### Phase 2: security & stability fixes (done 2026-12-10; ships with the Nix deploy)

**Done.** Four parallel branches, merged into `main`; details in `plans/progress/p2-security.md`, `p2-bugs.md`, `p2-build.md` (and `p3-nix.md` for config/paths). Summary:

- Security: mentions off by default with explicit opt-ins (pinbottom/welcome/ticket pings kept as intended), harness enforcement; null-prototype lookups everywhere user text is a key, reserved names; `--disable-proto=delete` on every shard; error reports deduped, ids-only, 30-day retention, in a new `error_reports` table; no file logs and no message content in logs.
- Stability: webhook role-rule crash fixed; discord.js cache limits and sweepers; lazy `words.json`; timed-events pending index and 7-day purge of completed events; Postgres race creating a new server's settings row fixed; shard count from `INTERPUNCT_TOTAL_SHARDS` (10).
- Bugs: every pinned `KNOWN BUG`/`NOISY` fixed (incl. the `createticketbtn` handler).
- Build: npm, Node 24, TypeScript 5.9, knex 3, discord.js 14.28, better-sqlite3 for tests, eslint 10/prettier 3 (nothing reformatted), `npm audit` clean, dead code removed (`tools/assetmanager` was kept then and deleted by R1).

**Follow-ups found during Phase 2** (not blocking the deploy):

- ~~`editmsg`/`updatemsg` make short links through Google Firebase Dynamic Links~~ **Done** (2026-12-10, `plans/progress/p-interaction-fixes.md`): they edit in a Discord modal; `viewmsgsource` replies with a file; nothing goes to Google, and the privacy policy no longer lists it. `sendmsg` writes in a modal too, and the message-creator codes (`s.pfg.pw`, also Firebase) are gone (`c8b9dfb`).
- ~~Game boards (`games` table) are kept forever and aren't tied to a server; add a retention.~~ **Done:** `games.last_used`, refreshed on every button press; games untouched for 90 days are purged daily (`src/retention.ts`; `plans/progress/p-deploy-retention.md`). Also: a removed server's data is now deleted 10 minutes later, once Discord's REST API confirms the bot isn't in it, and deploys run from GitHub Actions (`.github/workflows/deploy.yml`, `nix/deploy.nix`).
- ~~`src/discordjs-compat.d.ts` restores `send()` typing on group-DM channels; replace with `channel.isSendable()` at call sites and delete it.~~ Done (see `plans/progress/p-cleanup.md`).
- ~~79 eslint warnings (rules new since eslint 7); 6 more unreachable files that knip lists in `knip.json`.~~ Done: 0 warnings, `--max-warnings 0` in CI; the files are deleted and knip's file/dependency check is blocking (`p-cleanup.md`).
- ~~`--disallow-code-generation-from-strings` untried; an eslint rule against `obj[userKey]` on plain objects.~~ Done: the shards run with the flag (`ip!stats` no longer uses `broadcastEval`); the rule is `local/no-proto-key-lookup` (`p-cleanup.md`).
- ~~Ticket ping/welcome: a Manage-Bot admin without Mention Everyone can still make the bot ping a non-mentionable role~~ **Done** (2026-12-10, `plans/progress/p-interaction-fixes.md`): the allowed mentions are decided at set time from the setter's permissions and stored; same for welcome/goodbye and pinbottom, whose mention strip could also be bypassed by nesting.

The original Phase 2 task list, for reference:

Each fix flips a pinned test or adds one. Order: security first, then the disk/CPU bleeding, then user-facing bugs.

**2a. Security** (details and reasoning in the "Security" section below)

1. Mentions: a client-level default `allowedMentions: { parse: [] }` in `bot.ts`, and explicit opt-in where a ping is intended. Fix the confirmed and suspected paths:
    - **confirmed:** libfancy replies allow `@everyone` (`fancylib.ts:715–719`, `mtmentions()` is always true)
    - `pinbottom` (`channelmanagement.ts:827`): strips mentions at set time unless the setter has Mention Everyone, then reposts with no `allowed_mentions`. Letting someone with Mention Everyone put pings in the pinned message is **intended** (decided 2026-12-10): with the client default turned off, pinbottom must opt in explicitly so this keeps working.
    - same send-without-`allowed_mentions` pattern, safe today only because of a check at set time: welcome/goodbye (`index.ts:45`), ticket header/ping/self-assign sends (`ticket.ts`, e.g. `:1272`). A set-time check also keeps working after the setter loses the permission; the send should carry the decision explicitly.
2. Prototype keys: lookups keyed by user text use `Map`, `Object.create(null)` or `Object.hasOwn`:
    - **confirmed crash:** `ip!help __proto__` / `ip!help constructor`
    - **confirmed crash:** button custom_ids `#0#constructor` / `#0#__proto__` / `#0#toString` (`ginteractionhandler` lookup)
    - **confirmed crash:** a `GAME|` button for a nonexistent game (`getGameData` doesn't check for a missing row)
    - `Database.getCustomCommands` builds `finalres[k]` from stored JSON on a plain `{}` (a `__proto__` key would replace that object's prototype; the add-command guard blocks it today, the data path should not rely on it)
    - No global `Object.prototype` pollution was found (probed custom commands, lists, help, buttons, confirmations). Run Node with `--disable-proto=delete` as a backstop.
3. Debug commands: **done** (2026-12-10): `createthread` removed, `eval` moved to the fun category (see "Debug commands"). `crash`/`warn` stay.
4. Dependencies: drop `html-minifier` (ReDoS CVE-2022-37620; minifying the ticket log isn't needed), `node-fetch` 2 → global `fetch`, knex 0.20 → 3, remove unused `async-request`/`bookshelf`, `js-yaml` 3 → 4 (`load` is safe by default in 4). Add `npm audit`/`osv-scanner` to CI.
5. Logging hygiene: no message content and no config values in logs or the `errors` table (also needed for the intents application).

**2b. Stability and disk/CPU**

1. `reportError`: dedupe by fingerprint + count, drop message content from context, cap retention (~30 days). Ignore expected Discord codes in TEat2: 10008 Unknown Message, 10003 Unknown Channel, 40033 already crossposted.
2. Fix the webhook / role-rule crash (`index.ts:702`, `:717`).
3. Cheap memory wins: discord.js `makeCache` limits + `sweepers`, remove `client.on("debug", console.log)`, load `words.json` lazily.
4. DB maintenance:
    - the old `errors` table isn't migrated (the backups and the move leave its rows out).
    - `timed_events_at2`: partial index `ON timed_events_at2 (time) WHERE completed = false`, then purge completed rows (keep ~7 days).

**2c. User-facing bugs** (one pinned test each)

- `/set prefix` silently lost on guilds without a settings row (`Database._set` only UPDATEs)
- the `createticketbtn` button has no handler
- tic tac toe and circle game: "not your turn" is unreachable
- inert panel buttons reply "Unsupported button kind"
- "A, B, or C" in role lists; prefix hint drops the space; `set show unknowncommand` hint; missing docs pages linked from errors
- `/spoiler` generic error on unrecognised files
- `speedrun disable` crashes (`Database.disableSpeedrun` sets `undefined`; knex refuses an empty update) and leaves the game set
- trivia: a non-zero opentdb response code is reported as an internal error (NOISY)

**2d. Build modernization** (needed for Nix packaging; most of 2a.4 lands here)

- Node 24 LTS everywhere: `.nvmrc`, CI. The tests already run the bot on Node 24.
- TypeScript 5 (this also lets `tsc` check the test files), current eslint/prettier, remove `ts-node`/`nyc`/`mocha`.
- Package manager: Yarn 3 Berry → npm or pnpm (simpler with Nix, and drops the committed `.yarn/cache`).
- Remove `cleanLogs()` from `shardmanager.ts` (it only served the removed logging feature).

### Phase 3: Nix deploy (done 2026-12-10)

Operating it: `plans/deploy-runbook.md`; details: `plans/progress/p3-nix.md`.

- `flake.nix` + `nix/`: package (`buildNpmPackage`, Node 24), NixOS module `services.interpunct`, the host `nix/hosts/interpunct/` (SSH keys only, firewall SSH-only, optional nightly auto-upgrade from a branch, zram + swap, journald limits).
- Hardening: one hardened systemd unit (`systemd-analyze security` 1.3), Node permission model (`--permission`, read app/config/credentials, write state dir only), the token in no process's environment (each shard reads the credential file), migrations as `ExecStartPre`.
- Secrets: plain root-only files in `/var/lib/interpunct-secrets` on the server, never in the repo; units needing an optional secret are skipped while it's missing. Only the restic password needs an off-server copy.
- Backups: nightly `pg_dump` into restic on bunny.net Storage's S3 API, 60 days; rclone fallback.
- Day-one monitoring: a heartbeat ping while every shard's gateway is connected.
- Tests: `nix flake check` incl. NixOS VM tests (Postgres 17, migrations, bot answering the fake Discord, hardening, heartbeat, backup + restore) and `nix/tests/local-smoke.sh`.
- Privacy policy and terms rewritten (`src/commands/help.ts`): lists render on the website now (`{List|…}`), contact `interpunct@pfg.pw`, security `interpunct.security@pfg.pw` (+ `/.well-known/security.txt`). `HOSTING` in `src/commands/help.ts` names the provider and region. Removing the bot from a server deletes that server's data (tested).
- The move itself: only the database dump was copied from the old server (without the `errors` rows and completed timed events), the bot token was reset, and the old server was retired.

The design choices, for reference:

- **What moves:** the current behaviour plus the Phase 2 fixes, still on **Postgres** (a modern version on NixOS). The database engine change is a separate step (Phase 7).
- NixOS host: flake with the bot package, systemd units hardened as in "Token isolation" (stage 1), `services.postgresql` with peer auth over a unix socket (no DB password), firewall (nothing inbound except SSH), SSH keys only.
- Backups from day one: nightly `pg_dump` to off-site S3-compatible object storage, kept **60 days**, with a restore test.
- Monitoring from day one (Phase 4 basics), plus an external uptime check, and the feature-usage counters (Phase 4) so data collects from the first day.
- **Privacy policy and terms of service** (see "Privacy policy & terms of service") rewritten to match what the Phase 2 code actually stores, live on interpunct.info with the deploy.
- **Only one instance may hold the token at a time**, or every command gets answered twice: stop the old bot before the new one starts.
- **Reset the bot token** when moving servers: treat a token that lived on an old machine as exposed.

### Phase 4: monitoring (done 2026-12-10)

- Prometheus metrics from the bot: events/sec by type, commands by name and result, REST calls by route/status (including 429s), gateway ping and reconnects, event-loop lag, heap/RSS, TimedEvents queue depth and lag.
- node_exporter + postgres exporter, Grafana dashboard, alerts (shard down, error rate, memory, disk, **unexpected REST routes or mention attempts refused by the proxy**).
- Structured logs to journald, replacing the file logs.
- **Done (2026-12-10):** `src/metrics.ts` (per-shard `/metrics` on 127.0.0.1:9400+N, no dependency, hook points for Phase 6), `src/log.ts` (journald priorities, `shard=N`), `nix/monitoring.nix` (Prometheus 30 s / 30 days, node + postgres exporters, Alertmanager → Discord webhook, Grafana behind a key cookie in Caddy at `https://bot.interpunct.pfg.pw/grafana/`), rules in `nix/monitoring/alerts.yml` (tested with promtool), dashboard in `nix/monitoring/dashboards/`. Report: `plans/progress/p4-monitoring.md`; owner steps: runbook "Monitoring".
- **Feature-usage data for product decisions** (text vs slash commands, which features to port first, what the intents application needs). Counters only, never content:
    - command invocations by command name × invocation kind (custom prefix, default `ip!`, bot mention, slash, button/context menu) × result
    - distinct guilds per day using each command and each invocation kind (a per-day set of guild ids, aggregated into counts and then thrown away)
    - custom command and quote-list invocations; autodelete rule matches by rule type (prefix / text-only / user / role / channel), because content-based rules need Message Content
    - features needing Message Content (text commands, content-based autodelete, ticket transcripts, word games), counted per guild, so the intents answers are backed by numbers
    - unknown-command replies (are people typing prefix commands that don't exist?)
- These counters don't need Prometheus: a daily aggregate table (`usage_daily(day, metric, key, count, guilds)`), shipped with the Phase 3 release so data accumulates from the start. Decide after ~4–8 weeks of data. **Done (Phase 3):** `usage_daily` (migration 20261210140000, `src/usage.ts`), 400-day retention; queries in `plans/usage-queries.md`.

### Monitoring: product and growth charts (done)

**Status (2026-12-11, report `plans/progress/cleanup-M1.md`):** done as a second dashboard, "inter·punct usage", with deploy annotations on both. Long-term data went the _alternative_ way below, without a Postgres datasource: the first bot process exports the database aggregates as gauges (`src/stats.ts`, also written to `stats_daily`), recording rules aggregate them (`nix/monitoring/recording.yml`), and a second Prometheus keeps only those `interpunct:*` series for two years. Raising the main instance's retention would have kept all ~10k series at 30 s (several GB a year), and a Postgres datasource stops working when Phase 7 moves to SQLite. Interaction and REST latency, guild counts and the identify budget are measured in the edge, so the command frameworks didn't change. Left: games started/finished per type, abandoned games and median length need a hook in the game code (the button-game port); "what people type that doesn't exist" isn't recorded (content), only how often.

The Phase 4 dashboard shows whether the bot is healthy. It doesn't yet show how the bot is used or growing. Add the following as new dashboard rows (or a second dashboard, "inter·punct usage").

**Where the data comes from.** Two constraints shape this. Grafana deliberately has no database access (see "Monitoring" in the runbook: no Postgres role, can't see the socket). And Prometheus keeps 30 days, too short for growth charts.

- _Prometheus, for live and 30-day views:_ gauges and counters from the bot and the edge, as today.
- _Long-term (months, years):_ the existing `usage_daily` table, plus a small daily snapshot table (`stats_daily(day, metric, key, value)`) written by the bot once a day: guild count, configured features, table sizes. Grafana reads these through a **Postgres datasource on a dedicated role that can only `SELECT` from a `stats` schema of views** over those two tables. It needs Postgres on 127.0.0.1 TCP with a scram password, kept as a Grafana credential like the admin password, and the Grafana egress firewall rule widened to 127.0.0.1:5432. Viewers can send any SQL through a datasource, so the views expose only aggregates (no ids), and the role gets a statement timeout and a connection limit. _Alternative_ if that is too much exposure: a tiny exporter turning the same views into Prometheus gauges, with Prometheus retention raised (a year fits in a few GB at our cardinality).

**Feature usage (analytics):**

- Commands per day by command, and by invocation kind (prefix default/custom, mention, slash, context menu, component), from `usage_daily`. The text-vs-slash split is the input to "do text commands stay" (see `plans/usage-queries.md`).
- Distinct guilds per day / rolling 30 days using each feature. "How many servers use autodelete / tickets / welcome / games" matters more than raw counts.
- Games: started and finished per game type, abandoned games, median length; active boards in the `games` table; boards purged by the 90-day retention.
- Autodelete: deletes per minute; rules by type; rules paused for missing permission (the `autodelete_permission` counter exists).
- Tickets opened and closed; welcome and goodbye messages sent; reminders set and delivered.
- Message Content features (text commands, content-based autodelete, word games) per guild, for the intents application.
- Unknown-command replies: what people type that doesn't exist.

**Guilds:**

- Guild count now: a gauge from each bot process's own guild state (`src/transport/guilds.ts`), summed, plus per shard to see the shard balance.
- Joins and leaves per day, and net growth. Leaves split into "removed" vs "server deleted/unavailable", and the delayed data deletions that ran (`guild_deletions`).
- Long-term guild count from `stats_daily` (one row per day), so growth is visible past 30 days.
- Active guilds (≥ 1 command that day / in 30 days) vs installed guilds.
- Optional: approximate members across all guilds, from `member_count` on guild create.

**Other useful charts:**

- **Interaction latency:** time from receiving an interaction to its initial response (p50/p95/p99), the share of interactions deferred, and "Unknown interaction" (missed the 3 s limit) per minute. This is the number behind the UX note about button latency, and it shows regressions after deploys.
- **Discord REST latency** by route (a histogram in the edge), not just status codes.
- **Deploy markers:** an `interpunct_build_info{commit}` gauge and a Grafana annotation on each change, so every graph shows when a deploy happened.
- **Gateway session budget:** `session_start_limit.remaining` from `/gateway/bot` (identifies left today); alert when low, since restart loops can exhaust it and then the bot can't connect for up to a day.
- **Backups and uptime:** age of the last successful restic backup and of the last heartbeat ping (node exporter's systemd timer states, or a textfile metric), with an alert past ~26 h.
- **Database:** row counts and sizes for the big tables (`games`, `timed_events_at2`, `error_reports`, `usage_daily`, the old `errors` table until it is dropped), from postgres_exporter custom queries; retention jobs' deleted rows per run.
- **Errors:** new error fingerprints per day (new bugs vs repeats), top error sources.
- **Edge:** mentions capped per hour, refusals by route, bot connections.

**Tests:** extend the monitoring VM test so each new panel's query returns data through Grafana (as the Prometheus plugin check does), and the stats role can read the views but nothing else.

### Phase 5: docs & website (done, apart from the markup)

Goal: good docs for every command, in Discord and on the website, generated from the code, slash-command first.

**Status (2026-12-10, report `plans/progress/p5-docs.md`):** done: plain-text slash descriptions with a CI check, the website generated from the code at build time (old outline, slash/text toggle, argument pills, recorded examples, Pagefind search), help in Discord matching how it was asked, redirects, the link checker, the Pages workflow and `nix build .#website`, `DocsGen.ts`/HTML builders/`docgen/` deleted. Left: rewriting the DG markup in the command files as Markdown (then deleting `parseDiscordDG.ts`/`parseDGv2.ts`), the "every command has an example" check, recorded examples in `/help`. Owner: enable Pages, domain, DNS, HTTPS (runbook "Website"). Since then (cleanup): the two DG parsers are one (`src/docs/parseDG.ts`), and the build checks that every command has an example (`src/docs/exampleCheck.ts`). The DG markup itself is still there (`src/docs/`).

- **One source of truth:** each command's definition carries its name, one-line summary, description, arguments (type + description), required permissions, category and examples. Generated from it: the Discord `/help` output, slash-command option descriptions, one website page per command, and the top.gg description. Hand-written guide pages (setting up tickets, autodelete recipes, …) stay as prose.
- **Slash first:**
    - In Discord, help matches how it was asked for: `/help` shows slash syntax and examples; `ip!help` shows text syntax with that server's prefix.
    - On the website, slash syntax by default, with a toggle (remembered in the browser; `?syntax=text` in links from `ip!help`) until the usage data decides whether text commands stay. Commands with no slash version yet are shown in text form, labelled "text command only"; that list is the Phase 8 porting backlog.
- **Generated examples:** an example is an input plus a small setup (e.g. "@mods has Manage Messages", then `/purge 10`). A docs build step runs every example through the test harness against the real bot and records the real reply (text, embeds, buttons), in both slash and text form where both exist. Rendered as Discord-style messages on the website (reusing the ticket log's message renderer) and as short text in `/help`. Every example is also a test: CI fails if an example errors. IDs, times and randomness are seeded/redacted like the tests do. **Owner decision 2026-12-10:** generated output (pages, recorded examples, sidebar) is never committed; it is generated in the site build (`npm run website:build`, the Pages workflow, `nix build .#website`), so there is no drift check and nobody has to regenerate before pushing.
- **Slash descriptions are plain text:** today some carry raw DG markup into Discord (e.g. `/ticket welcome` reads "Do {Command|ticket welcome} to unset"). Generate a plain-text form of each description for slash registration, and check in CI that none contains `{`.
- **CI checks:** every command has a summary, argument descriptions and at least one example; a link checker over the site and every URL the bot sends (fixes the "missing docs pages linked from errors" class of bug for good).
- **Markup:** Markdown with a few custom components (command reference, `{Interpunct}`, rendered example) replaces the DG markup. That fixes the `-` lists, which DG doesn't support at all, and deletes `parseDiscordDG.ts`/`parseDGv2.ts` and the HTML builders in `DocsGen.ts`. (HTML builders and `DocsGen.ts` deleted; the site converts the remaining DG at build time until the pages are rewritten.)
- **Website:** Astro (static) with Pagefind search. **Owner decision 2026-12-10:** keep the old site's outline and Discord-like theme (server sidebar with `#` channels, channel top bar, Discord colours) instead of a generic docs theme; Starlight was tried and dropped. Improved: typography and line length, the page scrolls normally, a phone sidebar, search (Ctrl+K or /), an optional light theme, command pages listed under their category like threads. The Discord look covers rendered example messages too. (The ticket log viewer, `viewticket.html`, is gone with ticket logs.) Built by the flake (`nix build .#website`).
- **Hosting (decided 2026-12-10: off Netlify):** GitHub Pages, deployed by GitHub Actions from this repository (`.github/workflows/pages.yml`: build on push to `main` or by hand → `actions/upload-pages-artifact` → `actions/deploy-pages`), custom domain `interpunct.info` (`CNAME` in the build output). The owner enables Pages with source "GitHub Actions", sets the custom domain, moves DNS from Netlify and turns on HTTPS (`plans/deploy-runbook.md`, "Website"). The old workflow that pushed `docs/` to a `gh-pages` branch is gone.
- **Redirects:** GitHub Pages ignores the Netlify-style `docgen/doc/public/_redirects`, so those redirects (e.g. `/support`, `/invite`, which the bot links to) become generated redirect pages (`website/redirects.json` → Astro `redirects`), covered by the link checker.
- Deployed after the Phase 3 bot deploy (except the privacy policy and terms, which go live with it).

### Phase 6: transport swap + token-isolating edge process (done)

**Status: done** (the message dispatcher moved to `@discordjs/core` in Phase 8, `src/dispatcher.ts`). **The edge is the only layout** (owner decision): no switch and no ShardingManager path; the bot never logs in with a token. Rolling back means deploying an earlier commit. The host config runs 2 bot processes.

- **Edge** (`interpunct-edge.service`, the only process with the token): it runs the shards (count from `GET /gateway/bot`) and a REST policy, and serves its own metrics and alerts. In development it reads `DISCORD_TOKEN` (`scripts/dev.sh` starts both).
- **Bot:** it has no token. Since cleanup D2 it has no discord.js either: `@discordjs/core` takes the edge's gateway events (`EdgeGateway`, `src/transport/edge-client.ts`) and `@discordjs/rest` goes through the edge's socket, with several shards per process.
- **Adapter:** an `@discordjs/core` client and our own guild state (`src/transport/guilds.ts`: roles, channel overwrites, the bot's roles, `permissionsFor`) run these:
    - interactions;
    - guild join/leave and data deletion;
    - `Info.myChannelPerms`;
    - the autodelete rules;
    - member join/leave (autoban, welcome, goodbye).
- **Memory:** discord.js caches only the bot's own messages and active members/users. With 3,000 guilds and 20,000 messages, one bot process went from ~760 MB RSS / 194 MB heap to ~470 MB / 127–167 MB. Without discord.js (D2), 3,000 guilds take ~7 KB of heap each instead of ~32–45 KB (`plans/progress/cleanup-D2.md`).
- **Tests:** every scenario test runs the edge in front of the bot; the `vm` NixOS test checks the isolation.

The rest of the port (the `messageCreate` dispatcher, `Info` and the old commands, reaction handlers/collectors, slash command helpers) was Phase 8's; the `Client` and its caches went in cleanup D2. Details: `plans/progress/p6-transport.md`, `plans/progress/cleanup-D2.md`.

- discord.js `Client` → `@discordjs/core` + `@discordjs/ws` + `@discordjs/rest`, behind an adapter so old handlers keep working during the transition.
- Split into two services (stage 2 of "Token isolation"): an **edge** service that holds the token, runs the gateway shards (`@discordjs/ws`) and a REST proxy, and an unprivileged **bot** service that gets events and makes REST calls over a unix socket.
- Several shards per process: e.g. 2–3 processes instead of 10.
- Our own minimal cache: guild settings, roles/permissions where needed. No message/member caches.
- Shard count from `GET /gateway/bot`, not hardcoded (Discord's limit is 2,500 guilds per shard).
- The scenario tests don't change: they talk to the fake Discord over the real protocol. The harness can run the edge in front of the bot to test the proxy's policy too.

### Phase 7: SQLite + Litestream

- Only after Phase 6 (few processes → few writers). WAL mode + `busy_timeout`.
- **Snowflakes:** use `better-sqlite3` with `safeIntegers`, or store IDs as text. The `sqlite3` driver returns `bigInteger` columns as JS numbers, which corrupts snowflakes.
- One-time pg → sqlite conversion script, rehearsed on a dump.
- Litestream for continuous off-site replication, which replaces the nightly dumps.
- The test suite already runs on SQLite. CI should keep running it on Postgres too until the switch.
- **Drop knex** in the same step. Once tests and production both run SQLite, plain SQL works everywhere, so knex's dialect layer is no longer needed. Replace it with a small typed data layer: `better-sqlite3` prepared statements, synchronous reads (which also removes the async settings cache in `Database.ts`), and numbered `.sql` migration files applied in a transaction at start. Knex migrations already applied in production are folded into one baseline schema. Until then, knex 3 stays (Phase 2d), because Postgres plus SQLite-in-tests needs the dialect layer.
- Drop `pg` with it, and the nightly `pg_dump` once Litestream restores have been tested.
- **No-eval flag vs better-sqlite3** (found in Phase 6): `better-sqlite3` builds its row objects with `new Function` (`lib/database.js`, `rowFactory`). A bot on SQLite can't run with `--disallow-code-generation-from-strings`, which production uses on Postgres (the launcher passes it to every bot process; the test harness adds it only on Postgres). Before the switch, pick one: read rows with `.raw()` and build objects ourselves (the typed data layer above can do this), patch the row factory, or accept losing the flag. Losing it weakens Phase 2's defence in depth, so prefer the first.

### Phase 8: finish the libfancy / slash-command migration, buttons over reactions (done 2026-12-11)

**Done** by the cleanup (`plans/cleanup.md`, stages A–D). The audit and design became `plans/framework.md`; instead of extending libfancy, a new framework (`src/bot/framework/`) replaced both libfancy and the old router, and every feature moved to `src/bot/features/`, text and slash forms from one definition. Games, panels and role buttons are persistent elements (buttons); ticket close/claim and the quickrank button on ticket headers are buttons; trivia, reaction ranking and old ticket invitations still use reactions (see "Buttons over reactions"). Tickets on private threads were not done. The plan as written:

- Port feature by feature to libfancy; text commands keep working.
- Move reaction-driven UI to buttons as each feature is ported (see "Buttons over reactions").
- Fix broken features as each one is ported (pinned by `KNOWN BUG` tests).
- Rebuild tickets on private threads (see "Tickets on private threads").
- (TimedEvents surviving restarts moved to "Next up: durable timed events".)
- Each ported feature declares whether it can run as a user-installed app (see "User-installable app", deferred).
- This is where most of the code reduction happens: one command framework instead of two (see "Repo cleanup").
- **Order of work, so sessions can run in parallel without conflicts:**
    1. _Audit first:_ go through every feature still on the old framework and list what libfancy is missing or does badly for it (components, modals, permissions, persistent state, text-command bridging, …). One document, no code changes.
    2. _Then change libfancy:_ make all the framework changes the audit found, in one series, before any feature moves. Feature ports then touch only their own files and don't fight over `fancylib.ts` / `SlashCommandManager.ts`.
    3. _Then migrate:_ port features in parallel, one session per group of unrelated features.
- **An independent review of every port:** each ported feature is reviewed by a reviewer agent that did not write it, given the before and after code (not the author's summary). It answers one question: is the code better, the same, or worse than before? Readability, size, duplication, error handling, tests. _Worse_ blocks the port: the point of libfancy is better code, so a port that makes things worse is either redone or shows that libfancy needs another change (back to step 2).
- **The rest of Phase 6's transport port happens here:** the `messageCreate` dispatcher, `Info` and the old commands, reaction handlers and collectors move to the `@discordjs/core` adapter (`core` in `bot.ts`) and our own state (`src/transport/guilds.ts`, `permissionsFor`) as each feature is ported. Then discord.js's `Client` and its guild/channel/role caches go (~80 MB per 3,000 guilds), and the bot keeps only what `guilds.ts` holds. **Done** in cleanup D2.

### Phase 9: Roc

Move the bot service to Roc, feature by feature, behind the Phase 6 edge. See "Roc" below.

## Security

Goal: nobody can get the bot token, and nobody can make the bot ping `@everyone`/roles or act outside a server's permissions. Today the bot is one Node process per shard that reads `config/config.json` (token, owners, error-reporting channel, bot-listing tokens) and holds everything in memory, so any code execution in the bot is a token leak.

### What the audit found (2026-12-10)

Pinned in `tests/scenarios/security.test.ts`, except where noted.

| finding                                                                                                                             | severity                                                                                             | status                   |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------ |
| `pinbottom` with `@everyone` (allowed when the setter has Mention Everyone) re-pings on every new message                           | intended behaviour                                                                                   | pinned test              |
| welcome/goodbye/ticket sends rely on a set-time mention check, with no `allowed_mentions` on the send                               | low today                                                                                            | pinned by existing tests |
| libfancy replies allow `@everyone` (`mtmentions()` always true)                                                                     | high                                                                                                 | KNOWN BUG test (earlier) |
| `ip!help __proto__` / `constructor` → internal error                                                                                | low (crash only)                                                                                     | KNOWN BUG test           |
| button custom_id `#0#constructor` / `__proto__` / `toString` → "Something went wrong" (dispatcher calls `Object.prototype` members) | low today; the same pattern with a different lookup could call an attacker-chosen inherited function | KNOWN BUG test           |
| `GAME                                                                                                                               | ` button for a nonexistent game id → internal error                                                  | low                      | KNOWN BUG test |
| custom command / list names `__proto__`, `constructor`                                                                              | refused (with a misleading message)                                                                  | test                     |
| `html-minifier` 4 ReDoS (CVE-2022-37620) on the ticket log                                                                          | medium (CPU DoS)                                                                                     | remove dependency        |
| ticket HTML log                                                                                                                     | removed (2026-12-10): ticket logs discontinued, transcripts only                                     | —                        |
| no `eval`/`new Function`/`vm`/`child_process`, no raw SQL, no `new RegExp` from user input, no inbound HTTP server                  | OK                                                                                                   | —                        |
| `config.json`, `secret.json`, `knexfile.json` are git-ignored; the token never appears in the repo                                  | OK                                                                                                   | —                        |
| errors table stores message content                                                                                                 | privacy, not token risk                                                                              | Phase 2b.1               |

### Fixes in code (Phase 2a)

- **Mentions by default off.** `new Client({ allowedMentions: { parse: [] } })` covers every discord.js send, including the paths nobody remembered. Intentional pings (ticket staff ping, welcome `{Mention}`, game turn pings) opt in with `users: [id]` / `roles: [id]`. Never `parse: ["everyone"]` for content that came from a user, unless that user had Mention Everyone in that channel _when it was set_ (what welcome does today; pinbottom does the same).
- **The fake Discord enforces it.** Add a harness check that fails the test when a bot message has content containing `@everyone`/`@here`/`<@&…>` and `allowed_mentions` would resolve those mentions, unless the test calls `allowPings()`. This turns "did we forget allowed_mentions somewhere" into a CI failure.
- **No prototype lookups.** Any table indexed by user-controlled text (commands, help pages, button handlers, custom commands, lists, game ids, settings keys) is a `Map` or a null-prototype object, or guarded with `Object.hasOwn`. Add an eslint rule against `obj[userKey]` on plain object literals where practical, and a test that feeds `__proto__`, `constructor`, `prototype`, `toString` into every command parser and custom_id prefix.
- **Node flags:** `--disable-proto=delete`, `--disallow-code-generation-from-strings`, and the Node 24 permission model (`--permission` with `--allow-fs-read` limited to the app and config, `--allow-fs-write` limited to the data dir; child processes, workers and addons denied unless needed). The `sqlite3` native addon needs `--allow-addons` until it's replaced; `better-sqlite3` also needs it, so plan for that.
- **Input bounds:** cap lengths on everything stored (custom commands, welcome messages, list names), and keep regexes we run on user content linear (no backtracking-heavy patterns).
- **Permission checks:** audit role-granting paths (quickrank, grantrolebtn, panels, ticket roles) so a user can never grant a role at or above their own highest role, or one with dangerous permissions (Administrator, Manage Roles/Guild/Webhooks, Mention Everyone), even if an admin configured it. Add tests per path.
- **Rate limits / blast radius:** per-guild limits on mass actions (purge size, autoban bans per minute) so a misconfiguration or compromised admin can't use the bot as a raid tool.

### Token isolation (defence in depth)

The idea: the process that parses untrusted input never has the token. A bot compromise then needs a second exploit (a privilege escalation to another Unix user) to get it.

**Stage 1, at the Nix deploy (Phase 3), with discord.js still in the bot:** discord.js needs the token in-process for the gateway, so this stage limits what an attacker can do with code execution but doesn't keep the token out of memory.

- systemd: `DynamicUser=yes`, `LoadCredential=token:/run/agenix/discord-token` (the token is a file readable only by that unit, never an environment variable, never in the Nix store), `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `NoNewPrivileges=yes`, `CapabilityBoundingSet=`, `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6`, `SystemCallFilter=@system-service ~@privileged ~@resources`, `ReadWritePaths=` only the data dir, `IPAddressDeny=` + allow only Discord and the stubbed third parties if practical.
- Read the token, then drop it: read the credential file at start and don't keep the config object (with the token) reachable from command code.
- Bot-listing tokens and the error-reporting config get separate credentials, only loaded by the code that uses them.

**Stage 2, with the transport swap (Phase 6):** two services, two Unix users.

- **edge** (user `ipbot-edge`, the only one with the token credential): runs the gateway shards and a REST proxy (`@discordjs/proxy`-style, or a small custom one). It forwards gateway dispatches to the bot over a unix socket, and accepts REST requests from the bot over a second unix socket, adding the `Authorization` header itself.
- **bot** (user `ipbot`, no access to the token file or the edge's `/proc`): all command and parsing code. Its systemd unit has `IPAddressDeny=any` except for the third-party APIs it needs. It can't reach `discord.com` directly at all.
- The edge's REST proxy is also a **policy layer** (a compromised bot still can't do everything the token allows):
    - Route allowlist: only the routes the bot uses (messages, reactions, channel/role/member edits used by features, interactions, application commands for the startup sync). Refuse everything else, e.g. `PATCH /users/@me`, `DELETE /guilds/:id`, application edits, webhook creation outside the features that need it.
    - Mentions: force `allowed_mentions` to `{ parse: [] }` merged with explicit `users`/`roles` ids when the bot didn't send one, and refuse `parse: ["everyone"]` unless an allowlisted feature asked for it. This is the same rule as the in-process default, enforced on the far side of the trust boundary.
    - Rate caps: refuse bursts that no feature produces (e.g. > N bans/min per guild, > N DMs/min, mass channel deletes) and alert.
    - Logging: refused requests go to metrics and alerts, never message content.
- The edge is small (no user-input parsing beyond JSON from the bot and Discord), so it's easy to review and has few dependencies. Interaction responses use interaction tokens (`/interactions/:id/:token/callback`, `/webhooks/:app/:token`), which work without the bot token; the edge just forwards them.
- If the edge is ever compromised, the attacker has the token. Keep it tiny, keep its dependencies pinned and audited, and keep it off the unix socket's other side (the bot can't send it arbitrary code paths, just HTTP requests checked against the allowlist).

**Operations:**

- Token rotation (runbook, "Secrets"): reset in the developer portal → replace the root-only token file → restart the bot. Do it when moving servers and whenever anything looks off.
- GitHub secret scanning is on for public repos (Discord auto-revokes leaked tokens); keep `config/` git-ignored, and add a pre-commit check for token-shaped strings.
- The host: SSH keys only, no password login, firewall closed except SSH, automatic security updates, and no other services under the same users.

## User-installable app (games anywhere) — deferred

_Deferred (2026-12-10): not part of the current modernization work; pick it up after Phase 8 or when the owner asks._

**Goal.** Let people add inter·punct to their own Discord account (user install), so they can play the button games (and other harmless fun commands) in servers where the bot isn't installed, and in DMs and group DMs.

**How Discord does it.** The application gets the _User Install_ installation context (developer portal → Installation; owner action), with its own install link. Each command declares `integration_types` (`0` guild install, `1` user install) and `contexts` (`0` guild, `1` bot DM, `2` private channels/group DMs). Interactions from a user install carry `authorizing_integration_owners`, `context` and `app_permissions` (what the app may do there; for a user install in a server without the bot, roughly "reply to this interaction").

**What works there and what doesn't.** In a server without the bot there is no gateway, no bot member, no guild/channel cache, no permissions and no REST access to the channel. The bot can only answer the interaction: the initial response, followups and edits of `@original` with the interaction token (valid 15 minutes), and on each button press a fresh token, so `UPDATE_MESSAGE` (type 7) can update the board indefinitely. Consequences:

- **Button games fit well:** tic tac toe, connect 4, checkers, ultimate/infinite tic tac toe, paper soccer, circle game, calculator, battleship, goi, trivia, … Each move is a button press answered with type 7. Game state lives in the `games` table, which isn't tied to a server (and has the 90-day retention).
- **Doesn't work** (and must not be offered there): anything needing the bot in the server: reactions or reaction-driven UI, timed edits after the 15-minute token window (e.g. a game timeout message edited by a timer, the quickrank timers), sending to other channels, reading members or roles, guild settings, autodelete, tickets, welcome, message tools, moderation. Opponent selection must use a `user` option (resolved in the interaction), not member lookups.
- **Per-command opt-in:** only commands explicitly marked user-installable get `integration_types: [0, 1]`; everything else stays `[0]`. A guild with both the bot and a user install keeps the normal guild behaviour.

**Work.**

1. Command registry: `integration_types`/`contexts` per command in the command definitions (one source of truth, Phase 5), synced with the global commands; slash descriptions as today. Start with the button games and a few stateless fun commands.
2. Interaction handling without a guild: the handler gets a context saying "guild install" / "user install in a guild without the bot" / "DM"; anything reaching for `info.guild`, the channel cache, guild settings, prefixes or permissions in the user-install context is a bug. Per-user preferences, if any are needed, go in a user-keyed table, not `guilds`.
3. Games: every move answered with type 7; no timers that edit the message after 15 minutes in the user-install context (a stale game simply stays as it is; buttons on a purged game answer "This game no longer exists."). Reactions-based games aren't offered there.
4. Edge policy (Phase 6): interaction callback/webhook routes are already allowed; check nothing else is needed and that nothing in the user-install path calls channel or guild routes (the edge refusal metric will show it).
5. Fake Discord: interactions with `context` 1/2, `authorizing_integration_owners` with only a user, `app_permissions` limited, no guild in the gateway, and REST refusing channel/guild routes for that guild. Tests: each user-installable command works there; non-opted-in commands don't appear; no channel/guild REST calls are made.
6. Docs and website: a user-install link next to the server invite, a "Use inter·punct anywhere" page, and the command reference marking which commands work with a user install.
7. Privacy policy: a user install stores the same game state as today, keyed by user and message, and no server data; say so. Usage counters (`usage_daily`) get an invocation kind `user_install`.
8. Owner actions: enable User Install in the developer portal, decide the install scopes, publish the install link.

Fits naturally with Phase 8 (each ported feature declares whether it's user-installable).

## UX overhaul — deferred

_Deferred (2026-12-10): not part of the current modernization work; an open-ended direction to explore after Phase 8._

Improve the bot's user experience across the board, not feature by feature. Ideas, none decided:

- **Unified settings:** one `/settings` entry point (a settings message with select menus and buttons, opening modals for text values) instead of a separate set/unset command per feature. Every feature's settings are described once (name, type, default, permission, help) and the UI is generated from that, like the docs are (Phase 5).
- **An admin website:** log in with Discord (OAuth2), pick a server you manage, configure the bot there (autodelete rules, tickets, welcome/goodbye, quote lists, …) with previews of what the bot will send. Needs a small authenticated API in front of the bot's data (never the token; see "Token isolation"), CSRF protection, permission checks against the server's current roles, and an audit log of who changed what. A larger attack surface than the bot itself: decide only after the unified settings model exists, since both would share it.
- **Consistent replies:** one style for success, errors, confirmations and "what next" hints; errors that say how to fix the problem (as the autodelete pause message does); private replies for anything only the invoker needs to see.
- **Discoverability:** the right-click menu as the place for message actions; slash command mentions in help and replies so features are one click away; onboarding when the bot joins a server (what it can do, how to configure it).
- **Fewer steps:** buttons and modals instead of multi-message text prompts and reaction menus (see "Buttons over reactions").
- **Latency shapes the feel:** every button press is a round trip through Discord, and that round trip is noticeably slow. A menu that takes several presses in a row can feel worse than one slash command with options, or a text command. Count the round trips in each flow and keep the common ones to one or two; prefer a modal (one round trip for several fields) or a select menu over chains of buttons; answer instantly where possible (type 7 updates, no extra deferral) and don't add confirmation steps that aren't needed. Try every new flow on a real client before deciding it's better.
- **Accessibility and localisation readiness:** plain-text fallbacks for image/emoji-heavy output; all user-facing strings in one place if translation is ever wanted.
  Measure before and after with the usage counters (`usage_daily`): command errors, abandoned flows, help lookups.

## Feature ideas — deferred

_Deferred (2026-12-10): not part of the current modernization work. Each one is picked up after Phase 8, when the feature it touches is on libfancy._

- **Games in voice calls (Discord Activities):** Discord lets an app run an embedded web app inside a voice channel (the Embedded App SDK; the app gets an Activity entry point and a URL mapping). Our button games could run there as small web pages, with the game state still on the bot. Needs: the Activity enabled in the developer portal (owner action), a hosted web client (a static site plus an authenticated API: OAuth2 code exchange via the SDK, no bot token anywhere near it; see "Token isolation"), and a game protocol the web client and the bot share. Start with one game (tic tac toe or connect 4) to learn the cost.
- **A list of panels with privileged buttons, so admins can revoke them:** today a panel with a button that grants a role (`grantrolebtn`, panels from the panel editor) stores everything in the posted message's `custom_id`; nothing in the database records that it exists. Once posted, the only way to stop it is to find and delete the message. Record each such panel when it is sent (server, channel, message, who sent it, what the button does), show the list in the server's settings (see "UX overhaul"), and let admins revoke an entry: the button then answers "This button was disabled by a server admin" and the bot edits the message to disable it. Also re-check on each press that the sender's permission still allows the action (e.g. that the role is still below the sender's highest role), as ticket pings and welcome messages now do.
- **A persistent currency for competitive games:** winning competitive games (randomword, trivia, the two-player button games, …) earns points that persist, per user (globally, or per server; decide). Show balances and a leaderboard. Decide what the currency is for before building it (nothing, cosmetic, server-configured rewards such as roles) and how to keep it from being farmed (no reward for playing yourself, per-day caps, minimum game length). Data: a user-keyed table, covered in the privacy policy and in data deletion.
- **Rock paper scissors against yourself:** RPS (`src/fancy/user/persistent/rock_paper_scissors.ts`) needs a "play against yourself" option, like the button games' "Join anyway" (`join_anyway` in `tictactoe.ts`), so a lone player can try it out. A self-played game earns no currency.
- **Older ideas** (from the old `NOTES.md`, `todo.md` and `CHANGELOG.txt`, 2019–2022; none is implemented, none is decided):
    - Slash commands: use command mentions in replies (e.g. the panel editor tells you to send a panel by clicking a `/panel send` mention), autocomplete for arguments, and register a server's custom commands as that server's slash commands.
    - Message context-menu commands (right click → Apps): "View message source" (the raw Markdown of a message) and "Edit message" (for messages the bot sent, e.g. panels).
    - Sticky message: re-post a chosen message at the bottom of a channel after each new message.
    - Write-only channels: messages are deleted at once and reposted in a staff channel (a "suggestions" or "report" box).
    - `send #channel` with an embed, optionally through a webhook with a custom name (needs Manage Server and Manage Webhooks checks).
    - Portals: mirror messages from one channel to another (possibly in another server), including edits and deletes, one-way or two-way; the sender needs Manage Server on both sides.
    - Command aliases: a server-defined alias for any command.
    - List commands that grow by reaction: react to a message to add it (optionally with author and link) to a custom list command.
    - A web page for editing a server's channels and roles in bulk (rename, reorder, create, delete; warns before deleting busy channels). Large; it needs the same authenticated web client as "Games in voice calls".
    - Invite tracking: who joined through which invite (named invites), optionally in welcome messages. Needs the Guild Invites intent and tolerates ambiguity when several people join at once.
    - A channel whose name shows a live count (e.g. online members). Channel renames are rate-limited to two per ten minutes.
    - When a command message is deleted, delete the bot's reply too (store command message id → reply id for a short time).
    - Speedrun commands (`wr` and others): cache speedrun.com responses for about ten minutes; when the cache is stale, answer from it at once and edit the reply when fresh data arrives.
    - randomword: render the word with Unicode characters instead of an image, for lower latency (check that it stays hard to copy-paste, the reason it is an image).

## Buttons over reactions

Buttons are clearer to users, don't need the bot to add reactions first, don't need Manage Messages to clean up, and don't need the high-volume `GuildMessageReactions` events for anything but quickrank. Move when each feature is ported (Phase 8), keeping old reaction handlers for messages already posted (ticket invitations live for years).

| feature                                           | today                                             | change                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ticket invitation                                 | react 📬                                          | "Create ticket" button (`createticketbtn` and its `CREATETICKET` handler exist, `src/commands/ticket.ts`: reuse them)                                                                                                                                                                                                       |
| ticket close / assign                             | react 🗑️ / 📝 on the header                       | "Close" / "Claim" buttons on the header, with the same permission checks                                                                                                                                                                                                                                                    |
| trivia                                            | answer reactions 🇦🇧🇨🇩                             | answer buttons; ephemeral "you picked X"                                                                                                                                                                                                                                                                                    |
| randomword                                        | 🏆 on the winner's message                        | keep it as decoration, or drop it; no input                                                                                                                                                                                                                                                                                 |
| error/warn/success on the user's message (`Info`) | ❌ ⚠ ✅ reactions                                 | output, not input; keep as is, or drop once text commands are rare. Not a blocker.                                                                                                                                                                                                                                          |
| quickrank reaction ranking                        | react with a rank emoji on someone else's message | **keeps reactions for now.** Parallel button path: when quickrank is set up in the server, the first message of a ticket (the bot's ticket header) gets a quickrank button. Clicking it shows the ranks the clicker is allowed to give (same checks as reaction ranking), and the chosen rank goes to the ticket's creator. |
| `helpers.getTwoPlayers`                           | reactions                                         | dead code; delete                                                                                                                                                                                                                                                                                                           |

## Tickets on private threads

Proposed for Phase 8, replacing tickets as channels in a category. Ticket logs were already dropped (2026-12-10: transcripts only).

- **A ticket is a private thread** in a channel admins pick (`/ticket setup #support`), opened by a "Create ticket" button there. The bot adds the creator. Staff with Manage Threads see every private thread; otherwise the staff role is mentioned in the thread, which adds its members. (Check how role mentions add members to private threads, and any limits, before relying on it.)
- **Close** locks and archives the thread instead of deleting a channel. The thread stays in Discord as the record, so transcripts become optional. Keep them while some servers rely on a transcripts channel; dropping them removes one of the reasons the bot needs the Message Content intent.
- **Buttons, not reactions:** Create, Close and Claim, with the same permission checks (see "Buttons over reactions").
- **Why:**
    - Setup needs no category with exact permission overwrites, and no Manage Channels or Manage Roles for the bot (the most common setup failure today).
    - No channel clutter, and no 500-channels-per-server limit.
    - Simpler code: no channel topics encoding the owner and state (`~`/`+`/`×`), no delete timers.
- **Settings that carry over:** welcome message, staff ping, autoclose (archive instead), creator-can-close, DM on close, self-assign.
- **Migration:** existing channel tickets keep working until they're closed. A server switches by running the new setup; until then its old setup keeps working. Old invitation messages (📬 reactions) keep their handler, as planned for all reaction UIs.
- **To check first:** private threads' availability on every server (they used to need a boost level), the bot's permissions (Create Private Threads, Send Messages in Threads, Manage Threads to lock/archive), and auto-archive timing.

## Repo cleanup & code reduction

**Status: done** by the cleanup (`plans/cleanup.md`), except what waits for Phase 7 (knex, `pg`) and `fuse.js` (kept). `deep-equal`, `moment`, `he`, `js-yaml`, `discord.js` and the hot reloading are gone; the layout below is reached (`src/edge/`, `src/bot/{main.ts,framework,features}`, `src/transport/`, `src/lib/`), with storage still at the top of `src/`. Kept as the record of what was planned.

**Repository weight (`.git` is 111 MB):**

- `.yarn/cache` (66 MB of zips) is committed. Goes away with the move to npm/pnpm (Phase 2d).
- `assets/santorini.afdesign` (80 MB): **deleted** from the tree (2026-12-10). The rest of `assets/` stays (emoji sources, game art, `checkers.afdesign`).
- To shrink the history as well: `git filter-repo` to drop `.yarn/cache` and `*.afdesign`, then force-push. That rewrites every commit hash, which is fine for this modernization repo but breaks forks/PR refs; alternatively, start a fresh history and keep the old repo archived.
- Delete committed junk: `.DS_Store`, `yarn-error.log`, `.nycrc.json`, and fold or delete `NOTES.md`/`todo.md`/`CHANGELOG.txt`/`DOCUMENTATION.txt` (move anything still true into `plans/` or the docs). **Done** (cleanup A5, `plans/progress/cleanup-A5.md`).
- `hosting/` and the Grafana stuff in `src/`: replaced by the Nix flake and Phase 4. Both **deleted**.

**Asset tooling:** `assets/assetmanager.ts` isn't imported by the bot, but it's the tool that rendered the emoji images and set up the emojis on the emoji servers. Keep it, and move it to `tools/` outside the bot's `tsconfig` include: today `assets/**/*` is compiled into `built/`, so a script that runs `child_process` ships with the bot. Give it its own small README and run command. **Moved, then deleted** (cleanup R1): with paper soccer's emojis final it synced an empty list, so a run deleted every emoji on its servers; the ids it produced are in `config/emojis/papersoccer.json`, the art stays in `assets/`.

**Dead code (unimported):** `src/ChannelDatabase.ts`, `src/CommandRouter.ts`, `src/commands/fun/cardgamerules.ts`, `egyptianwar.ts`, `gamelib/2048.ts`, `inkspill.ts`, `santorini.ts`, `src/commands/ipscript.ts`, `src/commands/web.ts`, `src/fancy/user/actions/bookmark.ts`, `components/ActionEditor.ts`, the unused libfancy permission files (`has_role.ts`, `manage_bot.ts`, `manage_messages.ts`), `helpers.getTwoPlayers`. (`src/shardmanager.ts`, now `src/launcher.ts`, is an entry point, not dead.) Delete them in one commit; the tests prove nothing reachable changed. Add `knip` (or `ts-prune`) to CI so it stays that way.

**Dependencies to drop** (each in the phase where its replacement lands; the fewer dependencies, the smaller the attack surface and the Nix closure):

| dependency                                                  | replace with                                                                                                                                                                                                                                                        | when                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `knex`, `pg`, `sqlite3`                                     | `better-sqlite3` + plain SQL (see Phase 7)                                                                                                                                                                                                                          | Phase 7                                           |
| `discord.js`                                                | `@discordjs/core`/`ws`/`rest` (Phase 6), or the edge protocol directly                                                                                                                                                                                              | Phase 6                                           |
| `bookshelf`, `async-request`, `html-minifier`, `node-fetch` | nothing / global `fetch`                                                                                                                                                                                                                                            | Phase 2d (in progress)                            |
| `deep-equal`                                                | `node:util` `isDeepStrictEqual`                                                                                                                                                                                                                                     | any time                                          |
| `moment`, `moment-duration-format` (5 files)                | `Date` + `Intl.DateTimeFormat`/`Intl.RelativeTimeFormat`/`Intl.DurationFormat` (Node 24 has all three). moment is only used for duration formatting (`durationFormat.ts`, speedrun times, uptime) and `fromNow` in the command-log/error dumps that Phase 2 removes | any time, test-first (time output is snapshotted) |
| `he` (trivia HTML entities)                                 | request opentdb with `encode=url3986` and use `decodeURIComponent`                                                                                                                                                                                                  | any time                                          |
| `js-yaml` (goi, spyfall data)                               | convert the two YAML files to JSON                                                                                                                                                                                                                                  | any time                                          |
| `fuse.js` (fuzzy "did you mean" for commands)               | a ~20-line edit-distance function, or keep it if the suggestions get worse                                                                                                                                                                                          | Phase 8                                           |
| `discord-markdown` (ticket HTML logs)                       | removed with ticket logs (2026-12-10)                                                                                                                                                                                                                               | done                                              |
| `ShardingManager`                                           | the edge + `src/launcher.ts`, several shards per process (Phase 6)                                                                                                                                                                                                  | done (removed 2026-12-10)                         |

**Systems to drop or shrink:**

- The `errors` table: once structured logs (journald) and metrics (Phase 4) exist, error reports go to the journal with the error code. The table only needs to exist if the support-server lookup by code is still wanted; if so, cap it hard (Phase 2b.1 dedupe + retention).
- `TimedEventsAt2`'s in-memory/DB split: see "Next up: durable timed events" (doesn't need to wait for SQLite).
- The old text-command framework (`Info`/`NewRouter`/`argumentparser`) once Phase 8 is done. Whether text commands stay at all is a product decision, and it is tied to the Message Content intent (see "Open questions").
- `docgen` and the DG doc markup: Markdown generated from command definitions.
- `Dockerfile`/`docker-compose.yml`/`hosting/`: replaced by the flake (`hosting/` deleted 2026-12-10).

**Duplication:**

- Two command frameworks (old `Info`/`NewRouter` text commands vs libfancy slash commands) — the biggest reduction, done gradually in Phase 8.
- Two doc-markup parsers (`parseDiscordDG.ts` and `parseDGv2.ts`): keep one.
- **Hot reloading** (**removed**, cleanup A5, except `src/fancy/fancyhmr.ts`, which goes with libfancy v1): remove it, there is one way to load code: start the process. `tictactoe.ts` watches `paneleditor`, `infinite_tictactoe` and `battleship` with `fs.watchFile` outside production and swaps them via `require.cache`; the bot-owner command `reloadgoi` reloads `goi.yaml` at runtime. Load once at startup. (Dev tools such as `tsc --watch` and `vitest` watch mode are fine: they rebuild, they don't patch a running bot.)
- Large commented-out blocks (e.g. `settings.ts`, `test.ts`): delete; git has them.
- `docgen` + the DG markup used to generate the website: consider plain Markdown docs generated from the command definitions.
- `words.json` (413k lines): load lazily, or ship a compressed word list.

**Suggested layout** (reached gradually, one move per PR, tests unchanged):

```
src/
  edge/            # Phase 6: gateway + REST proxy (token holder)
  bot/
    main.ts        # entry
    transport/     # adapter over @discordjs/core (or discord.js until Phase 6)
    framework/     # libfancy: command routing, interactions, permissions
    features/      # one folder per feature: tickets/, autodelete/, welcome/, quickrank/, games/, …
      tickets/
        commands.ts
        handlers.ts
        storage.ts
    storage/       # db access, migrations
    lib/           # small shared helpers
tests/
nix/               # flake modules, systemd units
plans/
```

## Code quality

**Status: done** by the cleanup (`plans/cleanup.md`): prettier with a CI check, strict lint and `noUncheckedIndexedAccess` (D3), the file splits and one framework (stages B–D), unit tests and coverage (`npm run coverage`), Dependabot, `CLAUDE.md` as the contributor guide. Not done: schemas for stored JSON (item 3). Kept as the record of what was planned.

Measured on `main`, 2026-12-10. Already handled by the cleanup work (`plans/progress/p-cleanup.md`): eslint warnings at 0 with `--max-warnings 0` in CI, knip blocking, `discordjs-compat.d.ts` → `isSendable()`, a lint rule against `obj[userKey]`. Phase 5 deletes the DG parsers; Phase 6 removes discord.js (~25 files import it).

Order: 1 → 8 → 9 → 2 and 3 (a directory at a time) → 4 and 6 together → 5 (= Phase 8). Items 1–3 and 8–10 can run in parallel; 4–6 go one feature at a time.

1. **Formatting.** Prettier would change 77 files (Phase 2 deliberately reformatted nothing). One `prettier --write` commit, listed in `.git-blame-ignore-revs`, then a format check in CI; turn `no-mixed-spaces-and-tabs` back on. Only after the parallel branches land.
2. **Make the type checker and linter real.** `tsconfig` is `strict`, but `eslint.config.mjs` turns off every `no-unsafe-*`, `no-explicit-any` and `ban-ts-comment`. Today: ~30 explicit `any`, ~69 `x!.` non-null assertions, 11 `@ts-ignore`/`@ts-expect-error`. Ratchet per directory (turn the rules on for a folder once it's clean, so it stays clean): the unsafe rules, `ban-ts-comment` with required descriptions, `noUncheckedIndexedAccess` (pairs with the `safekeys` rule), every remaining `"warn"` → `"error"`. Lint `tests/` and `tools/` too (ignored today).
3. **Typed data at the boundary.** `Database.ts` parses settings, games and events from JSON and trusts the shape (`tryParse<T>`). Give each stored blob a schema (e.g. zod or valibot) validated on read, with typed accessors; corrupt or old-format rows fail in one place instead of deep inside a handler. Makes Phase 7's move off knex easier.
4. **Split the oversized files by feature.** `tictactoe.ts` (2,226 lines, several games), `fun.ts` (1,670), `index.ts` (1,204: event wiring, autodelete, welcome, …), `fancylib.ts` (1,102), `ticket.ts` (1,057). Move to the "Suggested layout" above (one folder per feature: commands, handlers, storage, tests); `index.ts` only wires events to features. One move per commit, tests unchanged.
5. **One command framework** (Phase 8): the old router (`NewRouter.ts`, `argumentparser.ts`, `Info.ts`, `messages.ts`) and libfancy, bridged by `SlashCommandManager.ts`. Port feature by feature, then delete the old one. The biggest single reduction.
6. **Testable without the whole bot.** Every test runs the real bot against the fake Discord (~60 s, behaviour from the outside only). Pass the transport, database and clock into features instead of importing module-level singletons (`client` from `bot.ts`, `globalKnex`), so pure logic gets fast unit tests: argument parsing, durations, game rules, permission and mention decisions, the timed-event scheduler. Add vitest coverage reporting to find untested paths.
7. **Error handling and logging.** 4 empty `catch {}`, 51 `console.*` calls, many `.catch(() => {})`-style swallows with "funny" comments (`TimedEventsAt2.ts`). Everything through the structured logger (Phase 4) and `reportError`; lint against empty catches and `console`.
8. **Repo tidy-up.** `src/grafana stuff` (2020, a space in the name), `NOTES.md`, `todo.md`, `CHANGELOG.txt`, `DOCUMENTATION.txt` (move anything still true into `plans/` or the docs), `hosting/` (probably obsolete after the Nix deploy), root-level `words.json` and `messages.ts`. Triage the 77 TODO/FIXME comments: fix, turn into a plan item, or delete. Delete large commented-out blocks.
9. **Dependencies.** The "Dependencies to drop" table above (`deep-equal`, `moment`, `he`, `js-yaml`, `fuse.js` is a 5.0 beta). Add Renovate or Dependabot with grouped weekly updates, gated on CI.
10. **Contributor guide.** A short `CONTRIBUTING.md` (and `CLAUDE.md` pointing to it): architecture, how to add a command, test rules (pin behaviour first, `allowPings`, `timerScale`, both databases), lint/type expectations. Agents working on the repo follow it automatically.

## Intents application (Server Members & Message Content)

Do the privacy fixes first so the answers are true when submitted: no message content in error reports or logs (Phase 2b.1; done). Then submit. Screenshots/videos: record in a test server (list below) and upload them as unlisted links.

**Server Members Intent**

_Why do you need the Guild Members intent?_ (draft)

> Server admins configure interpunct to post welcome and goodbye messages when members join or leave (`guildMemberAdd`/`guildMemberRemove`), and to auto-ban accounts whose names match a pattern the admins set, at join time, to stop raid/spam bots. Admins also use a member count by role (`/members`) and rank/role-assignment features that resolve the members being given roles. We only act on member events in servers that enabled these features.

Screenshots/videos: setting a welcome message and a member joining; a goodbye message; setting an autoban rule and a matching account getting banned on join; `ip!members @role`.

_Are you storing any API Data off-platform?_ **Yes** (draft explanation)

> We store server configuration in our database: server, channel, role and user IDs that admins configure (e.g. which roles a rank grants, ticket owners and assignees, game players), and the welcome/goodbye text admins write. We don't store member lists, profiles or presence. Data for a server can be deleted on request, and is not shared with anyone.

**Message Content Intent**

_Why do you need the Message Content intent?_ (draft)

> 1. **Prefix commands and custom commands.** Many servers use interpunct's text commands (`ip!…` or a custom prefix) and server-defined custom commands; we are migrating to slash commands, but custom commands and many servers still rely on prefixes.
> 2. **Autodelete rules.** Admins set rules that delete messages after a delay based on content (e.g. messages starting with another bot's prefix, or link/text-only rules in media channels).
> 3. **Tickets.** On close, the ticket conversation is saved as a transcript to a staff channel in the same server, so the server keeps a record.
> 4. **Games.** Word games (e.g. `randomword`) read guesses typed in chat.
>    Content is processed in memory to run these features and isn't logged.

Screenshots/videos: a prefix command and a custom command; an autodelete rule deleting a matching message; a ticket opened, closed, and its transcript posted in the log channel; a randomword round.

_Can users opt out of having their message content tracked?_ **Yes** (draft)

> We don't track message content. It's read only to run features a server admin turned on (commands with the server's prefix, autodelete rules, tickets, games). Admins can turn each feature off; users can use slash commands instead of prefix commands; ticket transcripts only include the ticket channel.

_Are you storing message content off-platform?_ **Yes, limited** (draft; must be true after Phase 2b.1)

> Only content a user explicitly gives the bot to store: the text of a reminder until it's delivered, and server configuration written by admins (custom command responses, welcome/goodbye messages, ticket welcome text). We don't log or store other messages. Ticket transcripts are posted to the server's own Discord channel, not stored by us.

_Will the message content data be used to train ML/AI models?_ **No.**

**Worth considering before applying:** the fewer reasons, the easier the review. If prefix commands could go entirely (Phase 8), Message Content would only be needed for autodelete-by-content, tickets and word games; mentions (`@interpunct help`) and DMs get content without the intent.

## Privacy policy & terms of service

Both live on the website as Markdown pages with a "last updated" date and a change history, are linked from the Discord developer portal, and must agree with the intents answers and the code. Contacts: general `interpunct@pfg.pw`; security reports `interpunct.security@pfg.pw` (also in `/.well-known/security.txt`). Not legal advice: the owner decides governing law.

**What's wrong with the current privacy policy** (`src/commands/help.ts`):

- says the bot "does not collect message data". Untrue before Phase 2 (the `errors` table stored content); after Phase 2, reminder text and admin-written settings (custom commands, welcome/goodbye, ticket texts) are still stored and must be disclosed
- no retention periods, storage location, backups, or the third-party APIs some commands call (speedrun.com, opentdb, pastebin, inspirobot)
- "deleted when you kick the bot": `guildDelete` → `Database.deleteAllData()`; check it also covers timed events, game state and panels, and add a test
- nested `- -` lists that don't render

**Privacy policy outline:**

1. Who runs the bot; contact `interpunct@pfg.pw`.
2. What's stored and for how long: server/channel/role/user IDs needed for features; settings and text admins write; reminder text until delivered; ticket and game state; error reports without message content (30 days); aggregate usage counters (per command, not per user).
3. What isn't: other message content. Not sold, not used to train AI.
4. How message content is used: processed in memory for features a server admin enabled; ticket transcripts are posted to the server's own Discord channel.
5. Where: the server's provider and region (`HOSTING`); off-site backups kept 60 days. GDPR basics (legal basis: providing the service the server admin requested; access and deletion rights; contact).
6. Sharing: Discord; bot listing sites (server count only); third-party APIs only when a user runs the matching command, and only the query.
7. Deletion: automatic when the bot is removed from a server (removed from backups within 60 days); on request via the support server or email; how an individual user asks for access or deletion.
8. Children: Discord's minimum age applies.
9. Changes: announced in the support server; effective date.

**Terms of service outline:**

1. Acceptance; Discord's Terms and minimum age apply.
2. Acceptable use: no spam/raids through the bot, nothing illegal or against Discord's Terms, no attacking, overloading or exploiting the bot; report security issues to `interpunct.security@pfg.pw`.
3. Server admins are responsible for content they configure (welcome messages, custom commands, pinned messages).
4. No availability guarantee; features may change.
5. Users or servers may be blocked.
6. Changes with notice.
7. The existing warranty disclaimer and limitation of liability.
8. Contact.

## Debug commands

Decided 2026-12-10, done (pinned in `misc.test.ts`):

- `crash` / `warn`: throw an error / show a warning, for testing error reporting. Harmless; kept, no permission requirement.
- `eval`: a joke. It never evaluates anything; it pattern-matches a few inputs (it answers "no" to `client.token`). Kept, and moved to the fun category (`/help/fun/eval`, `src/commands/fun.ts`), so `fun disable` turns it off. It stays out of the fun help page's list. It must never become a real eval.
- `createthread`: **removed.** It was listed under `/help/owner/` but had no owner check, and created a public `demo-thread` (7-day archive) in the current channel and pinged the caller, a leftover from testing Discord's thread API. Anyone could use it to make the bot create threads, bypassing the server's Create Public Threads permission.

## Roc

Roc suits a bot well: pure functions for command logic, effects at the edges, and a platform that owns all I/O (which lines up with the edge/bot split: the platform would be the transport and storage). Caveats: Roc is pre-1.0 with breaking changes, there's no Discord platform, so we'd write and maintain one (in Rust or Zig) plus JSON/DB bindings.

It comes after Phase 6: the bot service already only speaks "events in, REST requests out" over a unix socket, so a Roc bot service could replace the Node one feature by feature behind the same edge, and the scenario tests (which talk real Discord protocol to the fake) verify the port without changes. Pure-logic pieces (game rules, the argument parser) are good first candidates. It starts once the bot is secure, stable, deployed and on the new transport (Phases 2–4 and 6).

## Open questions

- Is `MessageContent` / `GuildMembers` approval still active, or does it need the reapplication (drafts in "Intents application")?
- Keep text (prefix) commands long term, or slash commands only? **Decide from the Phase 4 usage data** (invocations and distinct guilds by invocation kind). This decides how much of the old framework survives Phase 8 and how big the Message Content case is.
- Which Message Content reasons can go before applying? Same data: the per-guild usage of each content-dependent feature.
- How many guilds actually use each feature? Configured features: query `guilds` settings. Actual use: the Phase 4 usage counters. Both set the Phase 8 porting order.
