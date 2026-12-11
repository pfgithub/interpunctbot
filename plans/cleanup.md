# Cleanup: every file, and Phase 8

_Started 2026-12-11. Living document; the orchestrating session keeps the queue below current._

Goal: clean code across the whole repository, including Phase 8 of `plans/modernization.md` (one command framework, buttons over reactions, the rest of the transport port), which is where most of the old code goes away. It builds on the "Code quality" and "Repo cleanup & code reduction" sections of the modernization plan.

## How the work runs

- One orchestrating session keeps this queue. Each task runs in its own cloud session, on its own branch `claude/cleanup-<task id>` cut from `main`. When it finishes, it messages the orchestrator with the branch and a summary.
- Every task that changes code gets an **independent review**: a separate session that didn't write it gets the diff (not the author's summary) and answers _is the code better, the same, or worse than before?_ (readability, size, duplication, error handling, tests). _Worse_ sends the task back. For framework ports, _worse_ can also mean the framework needs another change.
- The orchestrator merges reviewed branches into `main`, runs the full checks, and pushes. CI runs on `main` (SQLite, Postgres, docs build). Pushes to `main` never deploy.
- Rules for every task: `CLAUDE.md`. In short: no behaviour change by accident (pin first), moves and edits in separate commits, every commit green.
- A task that finds a bug pins it as a `KNOWN BUG:` test and reports it; it becomes its own task.
- Each finished task leaves a short report in `plans/progress/cleanup-<task id>.md`: what changed, what was found, what was left.

## Target layout

From the modernization plan, reached during the ports (one feature per task):

```
src/
  edge/          gateway + REST proxy (token holder)
  bot/
    main.ts      entry
    transport/   @discordjs/core adapter, own guild state
    framework/   the one command framework: routing, interactions, permissions, persistent components, docs
    features/    one folder per feature: commands, handlers, storage
    storage/     database access
    lib/         small shared helpers
```

## Stages

**Stage A: in parallel, no file moves.** Tooling, the Phase 8 framework audit, hygiene of the infrastructure files, dependency removals, repo tidy-up. Command files under `src/commands/` and `src/fancy/user/` get only what a task below names: they are rewritten in Stage C anyway.

**Stage B: the framework (one session at a time).** Build the one command framework from the audit (libfancy v2: `plans/libfancy-review.md`), prove it with the four ports the modernization plan names (rock-paper-scissors, `autodelete add channel`, one button game, ticket creation), and move the `messageCreate` dispatcher, reactions and collectors to the `@discordjs/core` adapter.

**Stage C: ports, in parallel, one feature group per session.** Each port moves the feature into `src/bot/features/<name>/`, onto the new framework, with buttons over reactions where the plan says so, and cleans it fully: no `any`, no commented-out code, no stray TODOs, errors through `reportError`/the logger. Text commands keep working. Independent review of every port.

**Stage D: removal and ratchet.** Delete the old router, libfancy v1, the DG parsers and discord.js's `Client`; turn on the strict lint rules (`no-unsafe-*`, `no-explicit-any`, `ban-ts-comment`, every `warn` → `error`, `noUncheckedIndexedAccess`) for each folder once it's clean; final whole-repository review; update the modernization plan and README.

## Queue

Status: `todo`, `running` (session), `review`, `merged`, `blocked`.

### Stage A

| id  | task                                                                                                                                                                                                                                                                                                                                                                        | files                                                                                                                                                                                                                                                                                                       | status                                                                                       |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| A0  | Prettier over everything, format check in CI, eslint style rules removed, `CLAUDE.md`, this plan                                                                                                                                                                                                                                                                            | everything                                                                                                                                                                                                                                                                                                  | merged                                                                                       |
| A1  | Tooling: coverage for the bot process (`NODE_V8_COVERAGE` in the harness + `@vitest/coverage-v8`), a coverage report per file written to `plans/progress/cleanup-A1.md`; lint `tests/` and `tools/` with the bot's rules and fix them; Dependabot with grouped weekly updates                                                                                               | `package.json`, `vitest.config.mts`, `tests/**`, `tools/**`, `eslint.config.mjs`, `.github/`                                                                                                                                                                                                                | merged (review: better)                                                                      |
| A2  | Phase 8 audit (no code changes): every feature on the old router and on libfancy, what the one framework must do for each (text + slash, permissions, docs, persistent components with stored state, modals, selects, collectors/reactions, usage counting, error style). Ends in a design for the framework and a port order with feature groups whose files don't overlap | reads everything; writes `plans/framework.md`                                                                                                                                                                                                                                                               | merged (design review: sound with changes; B1 applies them and updates `plans/framework.md`) |
| A3  | Hygiene of the infrastructure files: `console.*` → `src/log.ts`, swallowed errors → logged/`reportError`, `require` → `import` where possible, `@ts-ignore` → fixed or `@ts-expect-error` with a reason, `any` → real types, unclear names, commented-out code, TODO triage (fix, move to a plan, or delete)                                                                | `src/{Database,db,config,log,metrics,usage,retention,guildDeletion,launcher,migrate,paths,safekeys,mentions,messageActions,editInterval,autodeletePause,RequestManager,ShardHelper}.ts`, `src/transport/`, `src/edge/`, `src/fancy/lib/`, `src/docs/`, `bot.ts`, `migrations/`, `eslint-rules/`, `scripts/` | merged (review: better; suite also passed on Postgres)                                       |
| A4  | Drop dependencies: `deep-equal` → `util.isDeepStrictEqual`, `he` → opentdb `encode=url3986`, `js-yaml` → JSON data files, `moment`/`moment-duration-format` → `Intl` (pinned first: time output is snapshotted), `fuse.js` beta → stable or a small edit distance                                                                                                           | `src/durationFormat.ts`, files using those packages, `package.json`                                                                                                                                                                                                                                         | merged (review: better, after fixes)                                                         |
| A5  | Repo tidy: fold `NOTES.md`, `todo.md`, `CHANGELOG.txt`, `DOCUMENTATION.txt` into `plans/` or the docs; README for developers; `src/grafana stuff`; remove hot reloading (`tictactoe.ts` `fs.watchFile`/`require.cache`, `reloadgoi`); `words.json` and `messages.ts` placement (decide, and move only if nothing in Stage B/C depends on it)                                | root files, `src/grafana stuff`, the hot-reload code                                                                                                                                                                                                                                                        | merged (review: better)                                                                      |
| A6  | Nix, CI and website hygiene: dead options, comments, duplication in `nix/`, `.github/workflows/`, `website/`                                                                                                                                                                                                                                                                | `nix/`, `flake.nix`, `.github/workflows/`, `website/`                                                                                                                                                                                                                                                       | merged (review: better; production derivations confirmed identical)                          |

### Monitoring (alongside the stages)

| id  | task                                                                                                                                                                                                                                                                                                                                                                                                          | files                                                                                                                                                                        | status                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| M1  | Product and growth charts: everything in `plans/modernization.md` "Monitoring: product and growth charts" (feature usage, guilds, interaction latency, REST latency, deploy markers, gateway session budget, backups/uptime, database sizes, errors, edge), with the VM test extended so every new panel's query returns data. Starts after A3 merges (A3 owns `src/metrics.ts`, `src/usage.ts`, `src/edge/`) | `src/metrics.ts`, `src/usage.ts`, `src/edge/**`, a new stats module, a migration for `stats_daily`, `nix/monitoring*`, `nix/tests/monitoring.nix`, `plans/deploy-runbook.md` | merged (review BETTER) |

### Docs content

| id   | task                                                                                                                                                                                                                                                 | status                                                           |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| DOC1 | Audit all docs content; `plans/docs-style.md`; rewrite the standalone pages (`src/commands/help.ts` guides, `website/src/content/`); per-command improved text in `plans/docs-content.md`. No command files. Merge before G11 (which owns `help.ts`) | merged (review BETTER)                                           |
| —    | Every B2/Stage C port copies its commands' entries from `plans/docs-content.md` and follows `plans/docs-style.md` (part of each port's definition of done)                                                                                           | —                                                                |
| DOC2 | After Stage C: final docs pass in the framework's docs format; check every port took its entries; the "every command has an example" check                                                                                                           | merged (review: BETTER; 1 must-fix fixed); DOC3 redirects merged |

### Test reliability

| id  | task                                                                                                                                     | status                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| F2  | Flakes (timed-events purge, data-deletion rejoin, edge-shards ports, autodelete-storage on Postgres) and the data-deletion privacy races | merged (review BETTER after a must-fix) |
| F1  | Fix the flaky tests (edge-shards `ip!stats`, battleship on Postgres, data-deletion rejoin) at their cause                                | merged (review BETTER)                  |

### Dependency upgrades

Dependabot opens one PR per major npm update; these are the majors it found on 2026-12-11 that need real work, each a task:

| id  | task                                                                                                                           | status                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| U1  | `@discordjs/ws` 1 → 2 and `undici` 6 → 8 (the edge and transport); after M1 merges                                             | merged (review BETTER)                                                |
| U2  | TypeScript 5.9 → 7 and vitest/`@vitest/coverage-v8` 4 → 5; in Stage D, when few sessions run                                   | vitest 5 merged; TS 7 deferred to U4 (review-U2)                      |
| U3  | `actions/upload-pages-artifact` 3 → 5 and `actions/deploy-pages` 4 → 5, with a manual Pages run (only a deploy exercises them) | done (upload with include-hidden-files; CI exercises the upload step) |

### Stage B (after A2)

Port plan details: `plans/framework.md` §3 (whole top-level commands/prefixes per task).

| id   | task                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | status                                                                                                      |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| B1   | Build the framework under `src/bot/framework/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | merged (review: better, after fixes)                                                                        |
| B2.1 | All of `/autodelete` (slash; `text: false`, the text forms go to G1), with its known bugs (3, 16, 17, 20, 21)                                                                                                                                                                                                                                                                                                                                                                                                              | merged (review BETTER)                                                                                      |
| B3   | Dispatcher: `messageCreate`, reactions, transient collectors on the `@discordjs/core` adapter. After C0                                                                                                                                                                                                                                                                                                                                                                                                                    | merged (review BETTER after a must-fix: vote collectors use `idle`, no 15-min cap)                          |
| B2.2 | Ticket creation (`CREATETICKET`). After C0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | merged (review BETTER after a must-fix: stored events run in process 0, not the guild owner)                |
| B2.3 | All of `/play` and the game prefixes (`GAME`, `NONE`, `boo_btn`, `TESTSAFEMODE`, `fancylib`): every button game, RPS, trivia, randomword, goi; games → `elements`; calculator player check; **finish battleship**; game metrics (started/finished per type, abandoned, median length: M1 follow-up). After B3 and B4                                                                                                                                                                                                       | merged (review BETTER after a must-fix)                                                                     |
| B4   | Framework ready for current Discord features (owner, 2026-12-11): research (components v2, selects, new modal components, user installs and contexts, attachments, polls, …) in `plans/framework.md`; message model covering embeds, legacy rows, v2 layouts and modals; command integration_types/contexts; updates upgrade v1 messages to v2 (owner: in-progress games re-styled later must keep working), v2→v1 is an error. No user-facing changes: existing output byte-identical. Runs alongside B3, B2.2 and wave 1 | merged (review BETTER after a must-fix: user-install commands in a server without the bot get no ctx.guild) |

### Stage C

| id                          | task                                                                                           | status                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------- |
| C0                          | Mechanical split of the shared files (pure moves), `plans/framework.md` §3.2. After A3, A4, B1 | merged (review BETTER)                       |
| Wave 1 (after C0, B2.1)     | G7, G8, G11                                                                                    | merged (G7, G8, G11; reviews BETTER)         |
| Wave 2 (after B2.2, B3, B4) | G1, G4, G5, G9, G10                                                                            | merged (G1, G4, G5, G9, G10; reviews BETTER) |
| Wave 3 (after B2.3)         | G3, G6                                                                                         | merged (G3, G6; reviews BETTER)              |

Every port: whole top-level commands/prefixes; its known bugs (list below); docs entries from `plans/docs-content.md` per `plans/docs-style.md`; independent review (better/same/worse).

### Repository basics

| id  | task                                             | status                 |
| --- | ------------------------------------------------ | ---------------------- |
| R1  | Repository basics (owner, 2026-12-11), see below | merged (review BETTER) |

R1: the project-level files the code tasks skipped. First an audit of every file outside `src/` and `tests/` (list each finding in the report), then fixes:

- `package.json`: name `interpunctbot`, `"private": true`, description, repository, a real version policy; scripts named for what they do (`start`/`dev` in place of `run-built`, `test-watch`), each one used and documented, none POSIX-only where a cross-platform form is easy (`docs:examples`' inline `VAR=`).
- `tsconfig.json`: `target`/`lib` for Node 24 (today es2020/es2019), and whether `module` stays CommonJS (say why either way; ESM is a separate task if wanted).
- `.gitignore`, `.prettierignore`, `knip.json`, `eslint.config.mjs`: entries for files that no longer exist (`logs`, `.restarting_interaction`, `secret.json`, …).
- `scripts/` (`agent/`, `guildstate-memory.mjs`), `tools/`, `assets/` (names with spaces, design files, generated output): keep, move, document or delete, each with its reason.
- `LICENSE`, `README.md`, `.github/` (dependabot, workflows), `.nvmrc`, `flake.nix` metadata: names, years, Node version all agree.
- Not in R1: moving the root `index.ts`, `bot.ts`, `messages.ts`, `words.json` (every port edits them; D1 and D4 do it).

### Elements: redraw on stale (owner, 2026-12-11)

| id  | task                                                                                 | status                 |
| --- | ------------------------------------------------------------------------------------ | ---------------------- |
| E1  | Element buttons keep working across updates and restarts: redraw on stale by default | merged (review BETTER) |

Owner decision: it is the command library's job that a clickable button keeps working across updates and restarts. A press that can't act (an older render, or a button whose action the current code no longer knows) redraws the element's current state instead of "This button is no longer active."; pressing again then acts. This is a deliberate user-facing change, done now rather than in the UX run.

### Stage D

| id  | task                                                                                                                                                                                                                                    | status                                                                                                          |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| D1  | Delete the old router, libfancy v1, the DG parsers, `SlashCommandManager.ts`'s bridge                                                                                                                                                   | merged (review BETTER after a must-fix)                                                                         |
| D2  | Drop discord.js's `Client` and caches                                                                                                                                                                                                   | merged (review: BETTER; 1 must-fix fixed)                                                                       |
| D3  | Strict lint rules and `noUncheckedIndexedAccess`, folder by folder                                                                                                                                                                      | merged (review: BETTER, no must-fix)                                                                            |
| D4  | Final review of the whole repository, every file including project files (R1's audit list as the checklist); root `index.ts`/`bot.ts`/`messages.ts`/`words.json` moved under `src/`; modernization plan, README and `CLAUDE.md` updated | merged: D4.1 moves, D4.2 framework/edge/core, D4.3 features/docs, D4.4 tests/tooling/plans (all reviews BETTER) |

### Demo site (prep for the owner's UX run)

| id  | task                                                | status                 |
| --- | --------------------------------------------------- | ---------------------- |
| X1  | Demo site foundation (owner, 2026-12-11), see below | merged (review BETTER) |

X1: a local server the owner starts with one npm script (`npm run demo`), which runs the real bot as a server process against the fake Discord (`tests/harness/fake-discord.ts`) and serves a browser UI. It is the base for a later UX run that compares before and after builds; X1 itself makes no user-facing bot changes.

- **Real bot, protocol level.** The demo drives bots only through the Discord API the fake speaks, never through `testCtx` or other internal APIs, so it works for any two commits. No hosting, no Pages, nothing in `website/`.
- **Simulated Discord UI.** Renders what the fake holds: channels, messages with content, embeds, attachments, polls, buttons, selects, components v2 layouts, ephemeral replies, edits and deletes, reactions, modals (all B4 modal components). The user can type text and slash commands (with autocomplete), click buttons, pick in selects, fill modals and react, as any of a few demo users with different permissions.
- **Latency model.** Configurable delays for REST calls and gateway events, with realistic defaults (about 150 ms per REST call, 50 ms per gateway event, documented), applied in the fake.
- **Flows as data.** A flow format (world setup plus steps: user sends, clicks, submits, waits for the bot) that runs in the demo UI and in vitest; convert a few scenario tests to show it works.
- **Before/after.** Run two bot builds side by side, each from a git ref (built in a worktree), each against its own fake with the same world, and play one flow on both. Showing a visual diff is a later step; side by side is enough here.
- Dependencies for the UI are dev-only. Document it in `tests/README.md` or a short `demo/README.md`. Linux and WSL only; no native Windows support (owner, 2026-12-11).

### Planned, not started (owner 2026-12-11: start only when the owner asks)

| id   | task                                                                                                                                                                                                                                                                                                                   | status                                                          |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| E3   | Log messages, alerts, per-user rate limit (below)                                                                                                                                                                                                                                                                      | planned: wait for the owner                                     |
| E4   | Coverage in CI (below)                                                                                                                                                                                                                                                                                                 | planned: wait for the owner                                     |
| UX-R | UX pass release prep: versioning and a user changelog (below)                                                                                                                                                                                                                                                          | planned: part of the UX pass                                    |
| SS   | Style showcase: hidden fun text commands (`ip!styles …`) that post every message feature the UX guide uses, so the owner can copy Discord's real styles for the demo                                                                                                                                                   | running (session_01UbiTY4V7NLF2TDPSm6HWfF)                      |
| UX-D | Demo flow viewer: switch to each step's member as you step, show the command being typed in the chat box; apply the owner's captured Discord styles (after SS)                                                                                                                                                         | planned: wait for the owner                                     |
| UX-E | Application emojis: a script (run by the owner with each bot's token) that downloads every emoji the bot uses (markers, `config/emojis`, games) from Discord's CDN and uploads them to the application, writing the per-application ids to config; the bot reads them like command ids, falling back to today's emojis | planned: wait for the owner                                     |
| F0   | UX phase 2 framework task (plans/progress/ux-phase0.md "Phase 2 split"), plus the owner's decisions in plans/ux-style.md: purge's ask-once checkbox (D6), DF1 `default_member_permissions`, DF2 `contexts: ["guild"]`, usage tracking for the hidden-errors setting and for the bot manager role                       | planned: wait for the owner (after the style guide is approved) |

**E3: log messages, alerts, rate limit.**

- Log messages. The bot logs only through `src/log.ts` (journald priorities, key=value fields); the only `console.*` in `src/` is the logger itself (demo, tests and scripts are CLIs and keep `console`). The ~107 messages are inconsistent: three prefix styles (`[guild] …`, `edge: …`, `speedrun: …`) and none; capitalisation; values interpolated into the text instead of fields (`Launched bot process ${index}/${count}`, `[${table}] failed to purge`); some levels (speedrun "got games" at info). Do: one component field (or one prefix style), a fixed message with values as fields, a level review, a logging rule in `CLAUDE.md`, and a list of the lines an operator acts on, each with its alert or runbook entry.
- Alerts. `nix/monitoring/alerts.yml` predates the metrics added since (e.g. D5.1's `interpunct_guild_reconciled_total`). Review every metric in `src/metrics.ts` and the edge's; add alert rules where an operator must act, with `alerts.test.yml` cases.
- Per-user rate limit. Nothing stops one user from spending a guild's (or the bot's) Discord rate limit with a command flood. Add a framework-level per-user limit (and per-guild for expensive commands, joining E2's `ip!members` limit), with a reply that says when to try again (UX style guide wording); pinned with tests. User-facing: the limits and the reply go to the owner for approval in the report.

**E5: limits audit** (owner 2026-12-11: "should you really be able to add an autodelete rule for 1000 years?"). Today the `duration` argument (`src/bot/framework/args.ts`) has no maximum, and most limits that exist are ad hoc (autodelete's 30 rules per guild). Do:

1. Inventory every user-controlled quantity and its current bound (or none), as a table in the report:
    - durations: autodelete, remindme, slowmode, ticket autoclose/deletetime, giveaways or games if any;
    - counts per guild: autodelete/autopublish rules, custom commands and lists, quotes, quickrank entries, panels and their buttons, ticket categories, pending reminders (per user too), welcome/goodbye texts;
    - lengths: names, labels, texts that are stored or sent (custom command bodies, panel labels, welcome messages), against Discord's limits (E2 covers what reaches Discord; this covers what gets stored and how much);
    - numbers: purge count, game sizes, dice/random ranges, anything parsed as a number (huge, negative, NaN, Infinity, fractional);
    - expensive actions: purge, member fetches, emoji uploads, transcripts.
2. Propose a limit for each (with the reason: Discord's own limit, storage, abuse, timers such as `setTimeout`'s 24.8-day maximum where code arms one directly), and the reply when it's hit (UX style guide wording, with the docs page updated). The table goes to the owner for approval before anything changes: the values are product decisions.
3. After approval: enforce at the right layer (argument types in the framework for durations and numbers: a `max`/`min` option; storage helpers for per-guild counts, in the same transaction as the write, as autodelete's limit does), each pinned first, with docs updated. Existing stored data over a new limit keeps working (no deletion), and that is tested.
4. Includes E3's per-user command rate limit if E3 hasn't done it; coordinate if both run.

**E4: coverage in CI.** `npm run coverage` exists but CI doesn't run it. Run it in CI (one job; no threshold at first, or a low floor), publish the report as an artifact, and note the TS 7 source-map caveat for U4 (review-U2).

**UX pass scope** (owner, 2026-12-11): real usability improvements, not reskinning. Each per-feature task starts with `plans/ux-style.md` section 12 (U1–U4): the feature's tasks and their steps today, a redesign of the common ones (panels and editors, bulk actions, filtering, defaults, discoverability, safety, merging/renaming/adding commands), a usefulness check of every setting and command, built in full (be bold: change, merge, rename, add or remove commands) with before/after steps and a demo flow per common task, plus sections 1–11. The owner reviews implemented features in the demo, not plans: no proposal step; nothing merges to main until the owner approves the feature in the demo. Example from the owner: autodelete becomes a panel to add many rules quickly and to filter the rules to the ones you care about.

**UX pass order** (owner decision 10, orchestrator's call): F0 first and alone; then the per-feature tasks of the phase 2 split, each of which may change its commands and add the commands the guide proposes for its feature (e.g. the three message-menu actions go with tickets, msgtools and quotes); new top-level commands (a user context menu "inter·punct") after the feature tasks; user install (start from every command, exclude those that make no sense outside a server) and ticket threads as separate tasks after that.

**UX-R: release prep (part of the UX pass).** `package.json` is fixed at 1.0.0 and there are no release notes. Before the UX pass ships: a versioning scheme, a user-facing changelog (website page and/or a short Discord "what's new"), and the release steps in the README (deploy stays the owner's).

Also in the UX pass: the user-visible "TODO" errors in `panels/editor.ts` (5) and the games' "TODO support" paths (`gamelibgames.ts`, `calculator.ts`).

Owner question, open: a data-access request path (the privacy page covers deletion only).

## Follow-ups found by tasks

- E2 (running, session_01UbiTY2fF1Y2yYgFyMgWteP; owner decisions 2026-12-11): one support link (interpunct.info/support); validate outgoing messages then drop the Invalid Form Body retry; ip!stats = sum of guild member counts; no member-list caching beyond on-demand, rate-limited use; LICENSE 2018-2026; website docs scripts work on native Windows; lockfile churn (`npm ci`, npm version). Owner: keep emoji.png; the dispatcher prefix change is accepted. One worker at a time from now on (owner).
- UX phase 0 (owner, 2026-12-11): merged (guide is a proposal until the owner approves it; decisions 1-10 in plans/progress/ux-phase0.md). Was: plans/ux-style.md (incl. slash command mentions, with an opt-in framework mechanism using per-application command ids), 3–4 before/after samples in the demo site, a phase 2 split. Owner approves before phase 2.
- UX pass (owner, later): the DOC2 wording items (list lines, /spoiler slash form, `ip!` in slash replies, the here/everyone refusal, slash group descriptions); no need to batch registration changes.

- D5: done. D5.1 merged (review BETTER), D5.2 merged (review BETTER):
    - D5.1 Privacy: a guild that removes the bot while it is down, or during any re-identify gap, never gets its data deleted (no GUILD_DELETE; absent from READY; GuildState's READY handler drops it silently). Pinned KNOWN BUG in data-deletion.test.ts. Fix: guilds known on a shard but missing from a fresh READY fire `left`; a startup reconciliation after READY on all the process's shards, batched and rate-limited (the first run schedules every guild ever left: tell the owner). See cleanup-D4.2.md and review-D4.2.md. Also: the edge's getThrottler caches a rejected promise like getShardCount did (review-D4.2).
    - D5.2 Settings JSON read-modify-write without a lock in customCommands, tickets, quickrank, pinbottom, autoban, welcome: a concurrent write can be lost; switch each to `Database.updateJson` (added by D4.2); updateJson should clone its defaultValue (review-D4.2 nit).
    - Docs: plans/framework.md §2.10 still lists the capital-prefix bug that D4.2 fixes (update after D4.2 merges).
    - Renames across framework and features: escapeLikeOldRouter, ErrorStyle "router"/"fancy"; move src/events/autoban.ts into the autoban feature on the member hooks; features/fun/snowflake.ts and channels/purge.ts onto src/lib/snowflake.ts; registry.ts import-time side effects (D4.2/D4.3 reports).
- Owner, before the next deploy (D5.1): deploy once with `reconcileRemovedGuilds = "dry-run"` and check the scheduled count in the logs (SQL in cleanup-D5.1.md), then switch to "on". Optional /privacy wording: "(if the bot was offline at the time, soon after it is back)". Nits: the `scheduled` metric counts ignored inserts; dry-run logs the full list every start; no alert rule yet.
- Owner, FYI (review-D4.2): the dispatcher fix means text starting with one of the 18 multi-word command names and continuing without a space (e.g. a custom command "settings prefixes") now runs the shorter built-in command instead of falling through.
- Owner / UX run (D4.2, D4.3 reports): user-facing typos ("permisison", "occured", "milisecond"); text.ts answers any numeric error code as missing permissions; panel editor TODO buttons; checkers no-legal-move rule; speedrun wr with a guest runner; ticket staff-ping race, react failure, transcript size; stale advice in settings removed-command notices.

- U4: TypeScript 7, once a stable 7.1 (JS API) ships and typescript-eslint supports it (`@typescript/native` peer). First make module resolution explicit and node-accurate (e.g. node20) as its own change; set `types` explicitly; port eslint-rules/no-proto-key-lookup.mjs off the 5.x API. See review-U2.md.

- D4: review-D3 nits: Database.ts NotPromise type sits between the class JSDoc and `class Database`; a thrown updateAutodelete after deleteAllData writes an error_reports row (ids only, 30-day purge), note it beside the `_set` deleted-row follow-up; CmdSummary fallback text changed but unreachable.
- Owner choice (D3 report): drop SlashCommandManager's Invalid Form Body retry?

- Owner questions from DOC2 (cleanup-DOC2.md "For the owner"): support link mismatch; CmdSummary full description vs first sentence; page:false slash forms; ip! in slash replies; "here"/"everyone" substring refusal; slash group descriptions.

- D3: dead discord.js leftovers: tests/harness/no-network.cjs undici branch, interaction-replies.test.ts:110 test name, fake-discord.ts comments, plans/framework.md:36/:494; edge policy still allows GET /gateway/bot for bots (review-D2).
- Owner choice: ip!stats "Serving about N users" could sum GuildState memberCount instead of active users (review-D2 finding 3).

- Data deletion (F2 + review): the schedule-insert retry is in memory, so a restart during a DB outage loses that guild's deletion; a re-invite during process 0's deleting transaction plus a load in process 1 in those milliseconds can re-cache deleted settings (forget again after cancelGuildDeletion settles; a per-guild generation number). Owner: D4 or a privacy follow-up.
- `fake.heldResponses`: clearing the map doesn't release an already-held response (review F2). Owner: D3.
- A rank whose second role PUT fails stays half given; the ranker gets the generic permissions error, not which roles were given (KNOWN BUG pinned by review D1). Have `giveRoles` say which roles it gave. Owner: owner's UX run.
- No test asserts the edge refuses a member PATCH now that its rule is gone (review D1). Owner: D3.
- `check-links.mjs` skips `src/docs/` (registry.ts, dg.ts, slashforms.ts) (review D1). Owner: DOC2.
- Role buttons (review G3): each press makes a REST GET for the sender (could near the 3 s limit under a 429; consider a cache); a role can't be removed once the sender can't give it; a role button with no role set previews as `ERROR_PERMS|missing|0`; an editor open across the deploy shows a red Overwrite once. Owner: owner's UX run.
- Demo (review X1): a failed mirrored step shows only in that side's log tab; the WebSocket has no Origin check (any page in the browser can drive the demo); interaction payloads send `authorizing_integration_owners: {}` where Discord sends `{"0": guild_id}` (also in the tests' fake); `interaction_metadata` lacks target fields; `useBot` doesn't reset latency/storeInteractionReplies between tests; stale symlinked `node_modules` for cached refs. Owner: owner's UX run (demo).
- Rank roles stored before G6 that are managed or @everyone still fail when given (G6). Owner: owner's UX run.
- `arg.tagged` doesn't forward or refuse G9's `resolve`; whichever of G1/G9 merges second makes tagged refuse a resolving kind (review G1). Owner: G9 reconcile.
- `updateAutodelete` accepts an async change silently; a row deleted mid-update misbehaves, as in `_set` (review G1). Owner: D3.
- The unreachable "error in argument [x]: x" text repeats itself (review G1). Owner: framework follow-up.
- A failed reminder's error report lost `user_id`; needs a per-feature error-context hook in timers.ts (review G10). Owner: framework follow-up.
- A zero-width space in "he​re" in framework argument errors (review G4). Owner: DOC2.
- G4 pinned product questions: lists edit turns a text command into a list; no edit for text commands; any 8 alphanumerics pass as a pastebin link; the first stored name wins. The backtick newline quirk is shared with G6's quickrank add named: one decision for both. Owner: owner's UX run.
- `config/config.example.json` uses placeholder sentences as values; copied as-is, the bot gets a bogus error-reporting channel (A5).
- `words.json` → the randomword feature as `words.txt`, one word per line (also `nix/package.nix`, `src/paths.ts`, `tests/scenarios/deploy.test.ts`); `messages.ts` helpers → `src/bot/lib/text.ts` early in Stage C, strings into each feature, the router part with D1 (A5).
- `src/metrics.ts` header comment still says per-shard ports (A6, for A3).
- CI doesn't format-check the Nix code (`nix fmt -- --ci`; evaluation and the package build are checked now); `flake-update.yml` doesn't build `vm-monitoring`, `monitoring-rules` or `website` (A6).
- The heartbeat unit could reuse `commonHardening` (security setting: decide deliberately) (A6).
- A6's nixfmt commit `062d565` is in `.git-blame-ignore-revs`: merge A6 with a merge commit, never squash or rebase it.
- A6 removed the `mkRemovedOptionModule` shims in `nix/module.nix`: a config outside this repo that still sets `services.interpunct.{shards,totalShards,edge.enable}` now gets "option does not exist" instead of the migration hint. Nothing here sets them (A6 review).
- G11: `ip!restart` never edits its "Restarting..." message (every restart now logs "could not report the restart" until fixed; more than the one-line fix: the reader in `bot.ts` cuts at a comma the message doesn't have, and the channel may be in another bot process): `src/commands/test.ts` writes `msg.channel` (stringifies as `<#id>`) where it should write `msg.channel.id`. Not pinnable with a test (the command exits the process); fix in G11 (A3).
- `Database.addError` is a no-op that `index.ts` calls 4 times: remove with its callers (A3).
- `.gitignore`'s bare `coverage` pattern ignores any folder named coverage (why the report script is in `tools/coverage-report/`): anchor it as `/coverage` (A1).
- Subcommands without an explicit route (e.g. `/set prefix`) show as text-only in /help and on the site: `collectSlashForms` keys by the last word (`SlashCommandManager.ts` ~1426) (DOC1). Owner: G11 (help), or gone once the group's port lands.
- libfancy slash commands have no linked docs pages (DOC1). Owner: each group's port (docs entries from `plans/docs-content.md`).
- `/ticket` welcome option promises `{Mention}`/`{Name}` but the welcome message doesn't substitute them (DOC1). Owner: G5.
- `/panel edit` and `/panel send` ignore the panel name (DOC1). Owner: G3.
- Battleship listed in help but unplayable (DOC1). Owner: B2.3 (finishing it), hide until then is not needed.
- The recorded purge text example captures the progress message, not the final reply (DOC1). Owner: G8.
- Old per-server message log files (DOC1): not a gap. Production is a new VM and nothing writes log files any more (owner, 2026-12-11). G11 removes the dead log-file code (`logging.ts` unlink, the `statePath("logs")` comment, the `interpunct/logs` StateDirectory entry). No code that deletes folders.
- Not in C0's ownership table: `fancy/user/commands/play/rock_paper_scissors.ts`, `fancy/user/persistent/rock_paper_scissors.ts`, `fun/goi.json` → B2.3. `fun/scp.md` is unreferenced → D1 deletes it (C0 review).
- Registration pin test doesn't pin the game registry: add `Object.keys(games)` to `dump-registration.cjs` (C0 review). Owner: B2.3.
- `src/autodeletePause.ts`: on the pausing denial the count is forgotten before `setAutodeletePaused` lands, so a message in that window still queues a 403 delete (F1). Owner: G1.
- monitoring.test selector check misses typos inside regex alternations (`a|b`) and skips `or vector(0)` expressions entirely (U1 review). Owner: any later monitoring touch (low priority).
- KNOWN BUG (pinned by B2.2): without an invitation set, a button-opened ticket is auto-closed even after the creator wrote; `onMessage` returns early so the topic never changes. Owner: G5.
- Two very fast ticket-button presses can create two channels (old race, B2.2). Owner: G5.
- KNOWN BUG (pinned by B3): a custom prefix with capitals never matches. Owner: G7 (prefix setting) or the dispatcher owner.
- KNOWN BUG (pinned by B3): a longer command name that fails the word check hides the shorter one (`ip!warn eventuallyx` → "not found"). Owner: dispatcher (a framework follow-up after B3).
- `fun enable`'s reply hard-codes `ip!` and a text command, also on slash (G7). Owner: G10.
- Move `/help/configuration` into the settings feature once G11's docsPages exists; move the autoban listener onto B3's hooks (G7). Owner: G11 / a follow-up after B3.
- Stored timed events run in the scheduler's process (process 0), which with 2 bot processes is often not the guild's owner; runs must not rely on `ctx.guilds` or the discord.js cache (documented in timers.ts). Consider routing a feature event to the owning process (B2.2 review). Owner: G5 (first heavy user), framework.
- A 🗑️ in the owner process during the ticket delete delay can close it twice: `__IS_CLOSING` flags are per process (B2.2 review). Owner: G5. Also suggested: a specific "category full" answer.
- `framework/runtime.ts` builds the Framework (and reads the feature list) at import time, so any old file a feature imports that statically imports the runtime makes a startup cycle (hit when merging B3 after B2.2; `ticket.ts` now imports it lazily). Build the runtime lazily or at startup. Owner: B4 or D1.
- B3 review notes: a message in a channel discord.js hasn't cached now runs hooks and framework commands (old commands there throw and are reported); legacy.ts's "caught up" wait can run ahead of discord.js draining pre-ready packets (startup only). Owner: D2.
- `Database.setAutodeletePaused` (`src/Database.ts` ~406-423) read-modify-writes the whole autodelete JSON and can lose a concurrent add/remove (F1 review). Owner: G1.
- The `settings …` removed notices stay on the old router because G9's aliases `settings events welcome/goodbye` share their first words (G8). Owner: G9 (drop or port those aliases, then move the notices).
- Removed notices need a docs `hidden` flag; `page: false` commands don't set `slashFormOfTextCommand` (so /help/channels/spoiler shows no slash form); help lookup by framework alias (`ip!help channels sendmany`) (G8). Owner: G11 / framework.
- G11 follow-ups: `/ping` stays old until G10 (ip!ping is G10's); the DG renderer puts a zero-width space in "here"/"everyone" in docs text (every argument error); `src/messages/emoji.ts` unused texts; no hidden docs flag (debug/owner pages are public); `/diagnose` has no docs page and links discord.gg/HVWCeXc; speedrun embeds keep old tab indentation; some docs examples hand-written (DOC2). Owners: G10, framework, D1, DOC2.
- Docs text found by the STE samples (2026-12-11): `/help/start` says the bot's role must be above "the members it bans" (should be: above those members' roles) → G11 (now in its docsPages) or DOC2; `ticket category`'s third common-problems fix doesn't say which permissions to turn on in the overwrite → G5; "permission overrides" in `autodelete add channel` → "overwrite" → G1. New sentence rules in `plans/docs-style.md` apply to every port's docs from now on; existing docs are brought in line by the port that owns them, or DOC2.
- B4 review follow-ups (framework, before the first UX use): the v1→v2 upgrade doesn't send `poll: null` (400 on a poll message); webhook edit docs say `embeds: null` vs `[]`: test a deferred upgrade on a dev bot; old attachments stay hidden on an upgraded message; default_values count vs min/max and min_values ≥ 1 for required modal selects aren't validated; buttons on DM/user-install replies answer "DMs not supported"; port guide's ctx.guild wording. Owner: framework follow-up (UX stage).
- `src/stats.ts` `configured()` reads every `guilds` row every 15 min: done in G7.
- `tests/scenarios/monitoring.test.ts` checks metric names only: also check dashboard label selectors against the fixture, so a label typo fails CI and not just the VM test (M1 review). Owner: U1.
- Edge relay: the onRender collector and its intervals aren't removed on close; a callback refused later counts as `unanswered` (M1 review nits). Owner: U1.
- `src/edge/gateway.ts` ~347-356 puts precise types on unchecked data forwarded from the bot: keep `d` as `unknown` and cast only at `manager.send` (A3 review; M1 owns the edge). Done in M1.
- KNOWN BUG tests from A4, each a small fix for the group that owns the code: `1mo`/`1y` durations print as "1 month, 10 hours, 29 minutes" / "1 year, 5 hours, 49 minutes"; just under 11 months prints "-1 weeks"; a speedrun time under 1 s prints "500s"; several fuzzy role matches also show the "exact same name" docs text (A4).
- `tests/scenarios/edge-shards.test.ts` "ip!stats counts every bot process's servers" is flaky (failed once on CI, `main` c310856; passed before and after).
- `tests/scenarios/button-games.test.ts` "battleship … place the carrier" is flaky on Postgres (failed once on CI, `main` fb93f3d; passed on rerun): the first cell reads `false`, likely a click racing the board write.

## Known bugs: owner decision 2026-12-11, fix all

Every known bug found so far gets fixed, each by the task that owns the code: pinned by a `KNOWN BUG:` test first (if it isn't already), then fixed in its own commit, with the test renamed to describe the right behaviour.

1. Role-grant buttons re-check nothing when pressed (fix as decided: new buttons carry the sender) — G3
2. Confirmation buttons accept a click from anyone — the group porting `CONFIRM` (G5)
3. `/autodelete remove` suggestions skip the permission check — B2.1
4. `ticket invitation` checks Manage Channels in the wrong channel — G5
5. Calculator has no player check — B2.3
6. Ticket auto-close and delete timers are lost on restart — G5
7. Panel-editor text-input handlers are never cleared — G3
8. `createTimer`'s timer list grows forever — C0 moves it to `src/lib`; fixed by its first port (G6/G10)
9. `RequestManager`'s confirmations map never removes entries — G3
10. `ip!restart`'s "Bot restarted" follow-up never arrives — G11
11. `quickrank add time >` is stored but ignored — G6
12. `rank` only finds cached members — G6
13. `userinfo` crashes on an uncached user — G10
14. Panel buttons `ERROR_PERMS`/`UNSUPPORTED` have no handler — G3
15. Purge progress ratio can exceed 100% — G8
16. "1 month"/"1 year" durations print stray hours — the framework's duration formatting (first port that touches `src/durationFormat.ts`, or B2.1)
17. Just under 11 months prints "-1 weeks" — same as 16
18. A speedrun time under 1 s prints "500s" — G11
19. Some fuzzy role matches also show the "exact same name" help text — the group owning role arguments (G6)
20. Text argument "2 days 3 things" drops the 3 — framework (B2.1 or a framework task)
21. Duration suggestions for "1h 2" drop the "1h" — B2.1
22. `Database.addError` is a no-op called four times: remove — D1 (C0 kept moves pure)

## Owner decisions 2026-12-11: spyfall, battleship, vote

- `vote` and `vote2` are deleted: Discord has built-in polls (task `delvote`, `session_01UbiTY3hicohxz5NAqhdMHg`). G10 no longer ports them.
- Removed text commands get a removed-command notice saying why or what to use instead (owner). `delvote` adds notices for vote, vote2 and spyfall; G8 carries them into its port of `removed.ts`.

- **Spyfall is deleted** (done on main): the command, its data, its tests. `ip!spyfall` gets a removed-command notice. G10 no longer includes it.
- **Battleship gets finished** in B2.3 (the button games port), not just ported: today only board setup works (`src/commands/fun/buttongames/battleship.ts`, written 2021, never completed). The two-player hidden-information design notes are in its history (`git log` on that file: "notes for how two player hidden information will work"). It gets its slash form once playable.

## Owner decision 2026-12-11: vote and vote2

- **`vote` and `vote2` are deleted** (Discord has built-in polls): the commands, their help lines, their tests. `ip!vote`, `ip!vote2` and `ip!spyfall` get a removed-command notice (`src/commands/removed.ts`). G10 no longer includes them.
