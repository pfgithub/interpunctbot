# Roadmap

_Open work only. Finished work is in git history: the modernization plan (phases 1–6 and 8), the cleanup's queue and its per-task reports were removed on 2026-12-11 once done. Keep this file current: remove what is finished._

Design references: `plans/framework.md` (the command framework), `plans/ux-style.md` (UX style guide, pending the owner's approval), `plans/security.md`, `plans/docs-style.md`. Operations: `plans/deploy-runbook.md`, `plans/manual-test-checklist.md`, `plans/usage-queries.md`. Contributor rules: `CLAUDE.md`.

## How the work runs

- One orchestrating session keeps this file. Each task runs in its own cloud session on a branch `claude/<task id>` cut from `main`, and messages the orchestrator with the branch and a report (what changed, what was found, what was left) when done. Reports go in that message and the commit messages, not in files under `plans/`.
- A task that changes code gets an independent review: a session that didn't write it reads the diff and answers _better, the same, or worse_. _Worse_ sends it back.
- The orchestrator merges into `main`, runs the full checks and pushes. Pushes to `main` never deploy; deploying is the owner's.
- No user-facing change by accident: pin first. A bug found is pinned as a `KNOWN BUG:` test and becomes a task.

## Running

Nothing.

## Owner actions

- **Before the next deploy:** deploy once with `reconcileRemovedGuilds = "dry-run"` and check the scheduled count in the logs, then switch it to `"on"` (`plans/deploy-runbook.md`, "Removed-server reconciliation", with the SQL for the expected count). Optional `/privacy` wording: "(if the bot was offline at the time, soon after it is back)".
- **Intents:** check whether the Message Content and Server Members approvals are still active; if not, apply with the drafts in `plans/intents-application.md`.
- **Open question:** a data-access request path (the privacy page covers deletion only).
- FYI: text starting with one of the 18 multi-word command names and continuing without a space (e.g. a custom command "settings prefixes") now runs the shorter built-in command instead of falling through (accepted).

## Planned: start only when the owner asks

| id   | task                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E3   | Log messages, alerts, per-user rate limit (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| E4   | Coverage in CI (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| E5   | Limits audit (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| UX-R | UX pass release prep: versioning and a user changelog (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| UX-D | Demo flow viewer: switch to each step's member as you step, show the command being typed in the chat box; draw what the demo doesn't yet: Discord replies (the reply bar), link previews, the silent icon, user-select chips with avatars, nested lists, the embed author/footer icons and "Today at" times, compact mode, the light theme, the button spinner, syntax and diff highlighting; highlight a message as mentioned only when it really pinged you (today any `<@you>` does, also with `allowed_mentions` empty). Menus and modals wait for the owner's samples. Done already: a modal per chat side, a line between steps, the step list scrolls on its own, the log folded away, the captured midnight styles for messages (2026-12-12) |
| UX-E | Application emojis: a script (run by the owner with each bot's token) that downloads every emoji the bot uses (markers, `config/emojis`, games) from Discord's CDN and uploads them to the application, writing the per-application ids to config; the bot reads them like command ids, falling back to today's emojis                                                                                                                                                                                                                                                                                                                                                                                                                               |
| F0   | UX phase 2 framework task (below, "UX pass"), plus the owner's decisions in `plans/ux-style.md`: purge's ask-once checkbox (D6), DF1 `default_member_permissions`, DF2 `contexts: ["guild"]`, usage tracking for the hidden-errors setting and for the bot manager role                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| U4   | TypeScript 7, once a stable 7.1 (JS API) ships and typescript-eslint supports it (`@typescript/native` peer). First make module resolution explicit and node-accurate (e.g. node20) as its own change; set `types` explicitly; port `eslint-rules/no-proto-key-lookup.mjs` off the 5.x API                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

**E3: log messages, alerts, rate limit.**

- Log messages. The bot logs only through `src/log.ts` (journald priorities, key=value fields); the only `console.*` in `src/` is the logger itself (demo, tests and scripts are CLIs and keep `console`). The ~107 messages are inconsistent: three prefix styles (`[guild] …`, `edge: …`, `speedrun: …`) and none; capitalisation; values interpolated into the text instead of fields (`Launched bot process ${index}/${count}`, `[${table}] failed to purge`); some levels (speedrun "got games" at info). Do: one component field (or one prefix style), a fixed message with values as fields, a level review, a logging rule in `CLAUDE.md`, and a list of the lines an operator acts on, each with its alert or runbook entry.
- Alerts. `nix/monitoring/alerts.yml` predates the metrics added since (e.g. D5.1's `interpunct_guild_reconciled_total`). Review every metric in `src/metrics.ts` and the edge's; add alert rules where an operator must act, with `alerts.test.yml` cases.
- Per-user rate limit. Nothing stops one user from spending a guild's (or the bot's) Discord rate limit with a command flood. Add a framework-level per-user limit (and per-guild for expensive commands, joining E2's `ip!members` limit), with a reply that says when to try again (UX style guide wording); pinned with tests. User-facing: the limits and the reply go to the owner for approval in the task's report.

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

**E4: coverage in CI.** `npm run coverage` exists but CI doesn't run it. Run it in CI (one job; no threshold at first, or a low floor), publish the report as an artifact, and note the TS 7 source-map caveat for U4.

**UX pass scope** (owner, 2026-12-11): real usability improvements, not reskinning. Each per-feature task starts with `plans/ux-style.md` section 12 (U1–U4): the feature's tasks and their steps today, a redesign of the common ones (panels and editors, bulk actions, filtering, defaults, discoverability, safety, merging/renaming/adding commands), a usefulness check of every setting and command, built in full (be bold: change, merge, rename, add or remove commands) with before/after steps and a demo flow per common task, plus sections 1–11. The owner reviews implemented features in the demo, not plans: no proposal step; nothing merges to main until the owner approves the feature in the demo. Example from the owner: autodelete becomes a panel to add many rules quickly and to filter the rules to the ones you care about.

**UX pass order** (owner decision 10, orchestrator's call): F0 first and alone; then the per-feature tasks of the phase 2 split, each of which may change its commands and add the commands the guide proposes for its feature (e.g. the three message-menu actions go with tickets, msgtools and quotes); new top-level commands (a user context menu "inter·punct") after the feature tasks; user install (start from every command, exclude those that make no sense outside a server) and ticket threads as separate tasks after that.

**UX-R: release prep (part of the UX pass).** `package.json` is fixed at 1.0.0 and there are no release notes. Before the UX pass ships: a versioning scheme, a user-facing changelog (website page and/or a short Discord "what's new"), and the release steps in the README (deploy stays the owner's).

Also in the UX pass: the user-visible "TODO" errors in `panels/editor.ts` (5) and the games' "TODO support" paths (`gamelibgames.ts`, `calculator.ts`).

## UX pass

Waits for the owner to approve `plans/ux-style.md` (after capturing Discord's real styles with `ip!styles`, `demo/README.md`, "Matching Discord's styling").

### Phase 2 split

**F0 comes first and alone.** The features then go in four waves. Each wave's tasks have no files in common. With one worker at a time, run them in the order listed. Sizes: S is about one session, M is a long session, L may need two.

| order | task                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | size                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| F0    | **Framework:** one error style (markers through `tone`, no `× Error:`); requires.ts wording (E2, E3); usage errors (E4); internal errors with a code on slash (E5); `commandRef` (S3); `confirm()` (D1–D5) and `paged()` (L3) helpers; `followUp`/edit original for routes and elements (W3); the double space; application emojis if approved; Discord features: `default_member_permissions` from `requires` (DF1) and `contexts` (DF2) if approved; `min_value`/`max_value`, `min_length`/`max_length` on args (DF4); an autocomplete helper for "existing things" (DF3); suppress-embeds on `Msg` (DF9); `{Timestamp | …}`in docs markup and a timestamp helper (DF8);`with_response` if a feature needs it (DF14). Pinned by new tests first | L   |
| W1    | **Settings** (`/set`, show errors, manage-bot role, `fun`) and **help** (help pages with mentions, onboarding text, docs examples)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | M                                                                                                                      |
| W1    | **Autodelete and autopublish** (lists, add/remove replies, the paused notes)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | M                                                                                                                      |
| W2    | **Channels** (purge with confirmation and progress, slowmode, send, spoiler) and **msgtools / welcome / pinbottom** (`/msgs`, warnings)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | M                                                                                                                      |
| W2    | **Tickets** (panels to v2, close confirmation, logs embeds, notices)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | L                                                                                                                      |
| W3    | **Games** (every board to v2 with upgrade tests; one "someone else's press" wording; trivia, randomword, rps, calculator, battleship)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | L                                                                                                                      |
| W3    | **Panels and role buttons** (editor: disabled-as-text buttons, `TODO` previews, overwrite question; role-button answers)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | L                                                                                                                      |
| W4    | **Quickrank**, **custom commands and quote lists** (pagination, empty states), **speedrun, emoji, fun, remindme, logging, autoban, debug** (small replies, typos)                                                                                                                                                                                                                                                                                                                                                                                                                                                        | M                                                                                                                      |
| last  | **DOC pass:** docs examples and error pages match the new replies; the DOC2 wording items (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | S                                                                                                                      |

Each phase 2 task:

- does the usability redesign (guide section 12, U1–U4), built in full for the owner's review in the demo (no proposal step), then runs the guide's checklist (section 13) on every command it owns;
- for any reply it changes, first pins today's reply, then changes the test with the reason in the commit message, per `CLAUDE.md`;
- removes a sample once its feature lands (the samples' four commands are in W1, W2 and W3).

Each phase 2 task:

- does the usability redesign (guide section 12, U1–U4), built in full for the owner's review in the demo (no proposal step), then runs the guide's checklist (section 13) on every command it owns;
- for any reply it changes, first pins today's reply, then changes the test with the reason in the commit message, per `CLAUDE.md`;
- removes a sample (`src/bot/features/uxsamples/`) once its feature lands.

### Found for the UX pass

- **Framework gap:** a route or element can't edit its answer after the first response (no `followUp`, no "edit original" on `ctx`). So a press can't show progress and then the result in its own private message (W3). Add this in F0.
- The double space after `@user,` in text replies with no marker (survey 13). Fix in F0.
- "Skipped 1 pinned messages", "Succesfully", "occured" and the other typos (survey 12). Each feature's task fixes its own.

- The DOC2 wording items: list lines, the `/spoiler` slash form, `ip!` in slash replies, the "here"/"everyone" substring refusal, slash group descriptions, CmdSummary's full description vs its first sentence, `page: false` slash forms. No need to batch registration changes.
- User-facing typos ("permisison", "occured", "milisecond"); `text.ts` answers any numeric error code as missing permissions; the user-visible "TODO" errors in `panels/editor.ts` and the games' "TODO support" paths (`gamelibgames.ts`, `calculator.ts`); checkers' no-legal-move rule; speedrun `wr` with a guest runner; the ticket staff-ping race, react failure and transcript size; stale advice in the settings removed-command notices.
- KNOWN BUG (pinned in `quickrank.test.ts`): a rank whose second role fails is left half given, and the ranker gets the generic permissions error. Owner decision (2026-12-11): no rollback, since Discord has no way to give roles as a unit and an undo can fail too. Instead the reply says which roles were given and which failed (`giveRoles` reports both), and the test is renamed to pin that.
- Role buttons: each press makes a REST GET for the sender (consider a cache); a role can't be removed once the sender can't give it; a role button with no role previews as `ERROR_PERMS|missing|0`.
- Rank roles stored before the port that are managed or @everyone still fail when given.
- Lists and quickrank product questions: lists edit turns a text command into a list; no edit for text commands; any 8 alphanumerics pass as a pastebin link; the first stored name wins; the backtick newline quirk (one decision for lists and quickrank).
- Before the first v2 upgrade of a message with a poll or attachments: the upgrade doesn't send `poll: null` (400), and old attachments stay hidden on an upgraded message; test a deferred upgrade on a dev bot. Also unvalidated: `default_values` count vs min/max, and `min_values` ≥ 1 for required modal selects.
- Docs: `/help/start` says the bot's role must be above "the members it bans" (should be: above those members' roles); `ticket category`'s third common-problems fix doesn't say which permissions to turn on; "permission overrides" → "overwrite" in `autodelete add channel`; debug and owner pages are public (no hidden docs flag).

## Follow-ups in code

Found during the cleanup and not yet done. Small; any task touching the code can take one.

- **"Commands cannot be used in this channel because I don't have permission to see it" (owner report, not investigated):** many commands work fine in a channel the bot can't see (a slash command's answer doesn't need it). The refusal should only apply to commands that can't work there.
- **Minesweeper is broken (owner report, not investigated):** Discord changed how it parses spoilers, and `ip!minesweeper`'s grid no longer lays out. The fix is a zero-width space (U+200B) between each `||` pair: `||💥||`, U+200B, `||⬜||` instead of `||💥||||⬜||`. When fixing it, remind the owner to fix https://pfg.pw/sitepages/discordsweeper too.
- Text that is now cut to Discord's limits when sent (E2) should be refused at input with a clear error instead: welcome/goodbye and ticket welcome messages, reminders, custom command text (slash allows 6000). A long line is cut at 2000 UTF-16 units, which can split an emoji or a markdown span.
- A friendlier text than "Uh oh! Something went wrong" when Discord refuses an element update (the element stays usable: the next press redraws).
- `GuildState` member counts have no floor at 0 and survive while a guild is unavailable (the edge floors its own count).
- The edge could drop `GUILD_CREATE` members other than the bot's before relaying (CPU and transient memory only).
- Edge sockets use named pipes on native Windows (E2), not yet run on real Windows: on the first run, watch for "REST proxy listening on \\?\pipe\…". Check which npm Dependabot uses (the lockfile needs npm ≥ 11.11).
- Data deletion: the schedule-insert retry is in memory, so a restart during a database outage loses that guild's deletion; a re-invite during process 0's deleting transaction plus a load in process 1 can re-cache deleted settings (a per-guild generation number would fix it). The reconciliation's `scheduled` metric counts ignored inserts; dry-run logs the full list on every start; no alert rule yet (E3).
- The edge policy still allows `GET /gateway/bot` for bots.
- `fake.heldResponses`: clearing the map doesn't release an already-held response.
- The demo's WebSocket has no Origin check (any page in the browser can drive it); interaction payloads send `authorizing_integration_owners: {}` where Discord sends `{"0": guild_id}` (also in the tests' fake); `interaction_metadata` lacks target fields.
- The unreachable "error in argument [x]: x" text repeats itself (`src/bot/framework/interactions.ts`).
- A failed reminder's error report lost `user_id`: needs a per-feature error-context hook in `timers.ts`.
- Stored timed events run in process 0, often not the guild's owner; consider routing a feature's event to the owning process.
- `Database.ts`: the `NotPromise` type sits between the class JSDoc and the class.
- Typed stored JSON: give each stored blob in `Database.ts` a schema validated on read, so corrupt or old rows fail in one place (eases Phase 7).
- CI doesn't format-check the Nix code (`nix fmt -- --ci`); `flake-update.yml` doesn't build `vm-monitoring`, `monitoring-rules` or `website`.
- `monitoring.test` misses typos inside regex alternations and skips `or vector(0)` expressions.
- Flaky: `edge-shards.test.ts` "ip!stats counts every bot process's servers" (once on CI); `button-games.test.ts` "battleship … place the carrier" on Postgres (a click racing the board write).
- A6's nixfmt commit `062d565` is in `.git-blame-ignore-revs`: never squash or rebase it.

## Later projects (not scheduled)

### Phase 7: SQLite + Litestream

- WAL mode and `busy_timeout`; there are few writers since the edge split (two bot processes).
- **Snowflakes:** `better-sqlite3` with `safeIntegers`, or store ids as text. The `sqlite3` driver returns `bigInteger` columns as JS numbers, which corrupts snowflakes.
- A one-time Postgres → SQLite conversion script, rehearsed on a dump. Litestream for continuous off-site replication, replacing the nightly dumps once restores are tested.
- The tests already run on SQLite; CI keeps running Postgres too until the switch.
- **Drop knex** in the same step: a small typed data layer on `better-sqlite3` prepared statements, synchronous reads (which removes the async settings cache in `Database.ts`), numbered `.sql` migrations applied in a transaction at start. Drop `pg` with it.
- **The no-eval flag:** `better-sqlite3` builds row objects with `new Function`, so a bot on SQLite can't run with `--disallow-code-generation-from-strings`, which production uses on Postgres. Before the switch, pick one: read rows with `.raw()`, patch the row factory, or drop the flag with a reason in `plans/security.md`.

### Docs markup

The help and docs pages are still written in DG markup (`src/docs/dg.ts`, `src/docs/parseDG.ts`; comments "DG markup until Phase 5"), converted at build time for the website. Rewrite them as Markdown with a few custom components (command reference, `{Interpunct}`, rendered example), then delete the DG parser. Also: recorded examples in `/help`.

### Buttons over reactions, the rest

Trivia answers by reaction (move to answer buttons with an ephemeral "you picked X"). Ticket invitations still accept a reaction (`createticketbtn` is the button form; keep the reaction handler for posted invitations). Quickrank's reaction ranking keeps reactions; a parallel button path (a quickrank button on the ticket header) is an option.

### Tickets on private threads (deferred, owner decision 9)

- A ticket is a private thread in a channel admins pick (`/ticket setup #support`), opened by a "Create ticket" button. Staff with Manage Threads see every private thread; otherwise the staff role is mentioned in the thread, which adds its members.
- Close locks and archives the thread; the thread is the record, so transcripts become optional (dropping them removes a Message Content reason).
- Why: setup needs no category with exact overwrites and no Manage Channels or Manage Roles for the bot (the most common setup failure); no channel clutter or 500-channel limit; no channel topics encoding state, no delete timers.
- Settings that carry over: welcome message, staff ping, autoclose (archive instead), creator-can-close, DM on close, self-assign.
- Migration: existing channel tickets keep working until closed; a server switches by running the new setup.
- Check first: private threads on every server, the bot's permissions (Create Private Threads, Send Messages in Threads, Manage Threads), auto-archive timing.

### User install (deferred, owner decision 8)

Let people add inter·punct to their own account, to play games and use harmless commands in servers without the bot and in DMs. Start from every command and exclude those that make no sense outside a server (owner). The framework has the `install` option and the user-install rule check (`plans/framework.md` 2.16).

- Works there: button games (each move answered with type 7, state in the `elements` table), stateless fun commands, the calculator, `/remindme` (check). Doesn't: anything needing the bot in the server (reactions, edits after the 15-minute token window, other channels, members, roles, guild settings).
- Work: `integration_types`/`contexts` per command; a handler context for "user install in a server without the bot"; the edge policy checked for that path; the fake Discord's user-install interactions with tests; docs (an install link, a "Use inter·punct anywhere" page, marking commands); a privacy line; usage kind `user_install`; owner: enable User Install in the developer portal.

### Feature ideas (none decided)

- Unified settings: one `/settings` entry point with selects, buttons and modals, generated from each feature's settings description.
- An admin website: log in with Discord, configure a server's features there with previews (needs an authenticated API in front of the bot's data, never the token).
- Games in voice calls (Discord Activities), with game state still on the bot.
- A list of panels with privileged buttons, so admins can revoke them (today nothing records a posted role button).
- A persistent currency for competitive games, with balances and a leaderboard (decide what it is for first).
- Rock paper scissors against yourself, like the button games' "Join anyway".
- Slash autocomplete for more arguments; a server's custom commands as its own slash commands.
- Message menu: "View message source" and "Edit message" for the bot's messages.
- Sticky messages; write-only channels (a suggestions box); `send #channel` with an embed or a webhook name; portals mirroring a channel; command aliases; list commands that grow by reaction; bulk channel and role editing on the web; invite tracking; a live-count channel name; delete the bot's reply when the command message is deleted; a speedrun.com response cache; randomword rendered as Unicode instead of an image.

### Phase 9: Roc (optional)

Move the bot service to Roc feature by feature behind the edge, verified by the scenario tests unchanged. The evaluation (2026-12-11, in git history) recommended keeping the TypeScript "Roc-shaped" (pure functions for command logic, effects at the edges) and treating a port as an optional, gated transliteration. The cost is writing and maintaining a Discord platform (Rust or Zig) on a pre-1.0 language; concurrency (a thread pool with blocking I/O) is not an obstacle.

## Open questions

- Keep text (prefix) commands long term, or slash only? Decide from the usage data (`plans/usage-queries.md`: invocations and distinct guilds by invocation kind). This also decides how big the Message Content case is.
- Which Message Content reasons can go before applying? Same data: per-guild use of each content-dependent feature.
