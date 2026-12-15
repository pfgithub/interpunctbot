# General issues

## 3. God-files to split

- **`tests/harness/fake-discord/routes.ts`**: the REST routes are split out of the fake, but `installRoutes` is still one function of about 790 lines.

## 4. Duplication

- **The framework's permission checks** (`roles.ts`, `mentions.ts`, `text.ts`, `requires.ts`) still write the bit test by hand; the features use `lib/permissions.ts` `hasPermissions` and the role order of `lib/role-order.ts` (D).
- **The same tiny helpers in many places:** markdown escaping in 3 or 4 variants, `manageBot` requires declared 8 times and written inline 21 times, `prefix + command` built 17 different ways. (`sleep` and `plural` have one copy each.)
- **Raw numbers where `discord-api-types` has names**: `framework/design.ts` types its design JSON with Discord's component numbers as literal types (the design code's format), and `panels/posted-message.ts` compares them (D, B).

## 5. Tests

- **About 120 fixed sleeps add up to about 117 s.** The worst is 35 s in `data-deletion-reconcile:187`, and several are 5 s or more. There's already an ad-hoc barrier (send a command, wait for its reply); make it a harness `discord.barrier(channel)`. Use `timerScale` for the long timer waits.
- **Helpers repeated across files:**
    - About 25 variants of the run-a-text-command helper.
    - About 8 copies of click-a-button-and-wait.
    - Component helpers (`rowsOf`/`buttons`/`idOf`) copied around.
    - `sub`/`str` option builders, the `POST_MSG` route constant, `sleep` and the bot's role by name: `tests/harness/helpers.ts` has them now, and six scenario files use it; the rest still have their own copies.
    - Role positions set by hand 30 times, with a workaround to tell the bot.
- **The fake Discord is weakly typed**: about 36 `any`, untyped components, and an untyped `RecordedCall.body`.
- **Wire snapshots are too big to review**: 12k and 9k lines. Render the components compactly.
- **The unit-test layout is inconsistent:**
    - The framework test harness is written 4 times.
    - `unit/harness/` holds tests _of_ the harness.

## 6. Tooling, CI and infra

- **Two tests copy the hardening flags**: `tests/scenarios/docs-output.test.ts` and `registration-order.test.ts` pass `--disable-proto=delete` themselves; the harness reads `nix/node-flags.json` (`tests/harness/node-flags.ts`) (B).

# Naming issues

## 2. Cryptic abbreviations

- **`Msg`, `md`, `cdn`, `fits`, `none`, `place`, `split`, `square`, `fire`, `label`** are exported from framework or feature modules (none in A's share). Short generic exports read badly at the import site.

# More issues

## Checked with grep

1. **Global mutable state and setup on import.** Mostly done: the bot is built once at startup (`src/bot/app.ts`, `createBot` then `startBot`) and passed in, nothing connects or registers on import, and the `set…` injectors and the tests' `vi.mock` workarounds for them are gone. The usage counters (`UsageCounts`, `bot.usage`; features count with `ctx.count`), the ip!stats IPC (`ProcessStats`) and the retention timers (`startRetention`) are objects made at startup now. Still module-level: the log (its process tag is set first thing by each entry point), the Prometheus registry and its metrics (`observability/bot-metrics.ts`, `db-stats.ts`'s gauges: process-wide, and counting before `startMetrics` serves them is harmless), the docs registry and the slash-mention ids.

2. **The injected clock is bypassed.** `ctx.now()` is used 40 times. In features, `Date.now()` is left only in `pictest/index.ts`'s raw gateway handlers (link expiry and the 15-minute watch): they have no ctx, and the runtime's clock is `Date.now` itself, so a clock passed in would be the same function; pictest runs only against real Discord. Elsewhere in `src/`, `Date.now()` is common in code that isn't feature code, so timer tests depend on wall-clock time. Games, fun commands and custom command lists draw from `ctx.random()`; only the error codes (`framework/errors.ts`) use `Math.random()`, as identifiers.

## Not checked yet, but worth a pass

3. **Function size and complexity.** eslint holds `src` and `demo` at 150 lines per function and complexity 30 (`eslint.config.mjs`), outside the framework, the docs, the bot's own files (`src/bot/*.ts`) and tests. Lower both as functions are split; the longest left under the rule are `db/guild-deletion.ts` `createGuildDeletions` (148, a closure factory), `demo/flow/modal-answers.ts` `modalAnswers` (119) and `panels/builder-view.ts` `renderMessage` (118), and the most complex `demo/ui/editor/canvas.tsx` `slotSpan` (29), `demo/flow/format.ts` `describeStep` (28) and `demo/flow/runner.ts` `start` (27). Outside the rule (D): `runtime.ts` `createFramework` (412 lines), `elements.ts` `pressElement` (211), `sitegen.ts` `generateSite` (206), `design.ts` `checkDesign` (171), `interactions.ts` `run` (155) and `handleInteraction` (116, complexity 34), `layout.ts` `wireLayout` (131), `app.ts` `startBot` (126), `dispatcher.ts` `listenForMessages` (112); complexity: `command.ts` `command` (32), `requires.ts` `checkRequires` (29), `embed.ts` (27), `feature.ts`'s constructor (26). In the harness: `installRoutes` (about 640 lines), `start-bot.ts` `startBot` (347), `fake-discord.ts` `handleHttp` (complexity 43) and `checks.ts` `checkMessageBody` (35).

4. **Type design.** Checked outside the framework, the docs and the harness: the flow runner's step result and the demo editor's fields are tagged unions, game command specs take the framework's `CommandDocs`, and earlier passes typed the style samples' route, the help panel's place, panels' saved-panel values, the games' button names, battleship's ships and the config file. `?: … | null` left there means three states (not loaded, none, a value: `transport/guilds.ts` `systemChannelId`) or a Discord or database shape; the `Record`s keyed by data are stored JSON read through null-prototype objects. Left:
    - **Branded ids (D):** a `Snowflake<K>` in `src/lib` (`GuildId`, `ChannelId`, `UserId`, `RoleId`, `MessageId`), branded where ids enter (gateway parsing, the ctx's ids, argument parsers) and by the stored-json checks when stored JSON is read, rolled out from the framework's `Ctx` to each feature, with `as GuildId` only in those parsers. Nothing outside the framework can start it on its own: every id a feature handles comes from the ctx.
    - **Element states:** an element can give the framework a stored-json check (`ElementDef.state`), which reads every loaded state before `render` and `update` see it; a row that doesn't fit is a `TypeError`, redrawn from the element's home page where it has one. Rock paper scissors, the calculator, the autodelete panel and the quickrank panel use it; rock paper scissors and the autodelete panel turn the checked state into a union (its stage, the open page) with a pure function. What they store is unchanged. Left: the tickets panel's drafts (C); a version for stored states (D).
    - **`HelpData.examples` (D)** is still a bag of optional fields.
    - **`transport/guilds.ts` `Guild` stays as it is (A, decided):** its name, owner and member count are optional because READY lists unavailable guilds without them; one object is updated in place as a guild comes and goes (so a union would mean replacing it on each change), and the accessors already answer undefined for an unknown value.

5. **Performance and resource hygiene.** Checked: the settings cache, collectors and in-memory timed events are bounded or expire, hot paths read cached settings, the startup reconciliation and timed-event cancels are batched, and the retention deletes use indexes. Left:
    - `games/random-word/` keeps every trophy winner's count in a map until a restart (by design, but unbounded).
    - db-stats reads the stored settings of every server that set something every 15 minutes to count features (each feature says how, `Feature.setupCounts`). Kept (A, decided): it is one query in one process, over the servers that changed a setting only, and a SQL count per feature would need each feature's stored shape written twice, in SQLite's and Postgres's JSON functions.

6. **Discord markdown to HTML twice.** The website draws Discord with the demo's `discord.css` now, but `demo/ui/markdown.ts` and `src/docs/site/html.ts`'s `discordMarkdownToHtml` still both parse Discord markdown (the website's reads DG markers and plain `@names`, the demo's Discord ids). Replacing the help pages' hand-written examples (`{ExampleUserMessage}`, `{ExampleBotMessage}`) with recorded example flows would leave one.

7. **Large generated files in git:** the wire snapshots (section 5). (The dashboards are built from `nix/monitoring/dashboards.mts`; the random word list is plain text, `words.txt`.)

8. **Determinism and isolation in tests.** Four full runs with `--sequence.shuffle.tests` (seeds 4242, 7, 11, 23) found 17 tests that relied on earlier tests in their file; all are fixed, and the last run passed. `data-deletion-reconcile`'s suite is `{ shuffle: false }` on purpose (steps of one bot's life, starting from what it did at startup). Temp dirs: the unit tests clean theirs up; `tests/harness/start-bot.ts` never removes its `ipbot-test-` config dir (with the SQLite database in it), one per test file (D). Within a file, tests share one bot and one fake Discord, so a check that counts every call or row of a kind (not this test's) can still be wrong after another test; filter by this test's channel, guild or mark. Worth an occasional shuffled run.

# Parallel sources of truth

Code that rebuilds, guesses or re-checks something another part of the program already
knows. Each one wants a single source that the others read, not a check that they agree.

- **The docs refer to commands and pages by strings, and a drift check catches mismatches.**
    - `help/catalog.ts` lists topics by docs path and command name, and a page's `panel` names a settings area by string. `src/docs/drift.ts` checks after the fact that each exists (it imports `settings/home` and `help/catalog` to do it). Links between pages and `{Command|…}` references are checked when the docs registry is built.
- **Command calls written by hand in messages:** most go through `callOf` now (emoji, purge, send, the `lists` texts). The ones left are listed under "Found in the second-opinion pass" (rule 13): each is blocked by an import cycle between the command and the module that writes its name.
- **Help paths are written per command** (`/help/customcommands/quotes/remove` for `command remove`, `/help/channels/slowmode/set`). Each feature picks its own hierarchy, and a feature's panel page sits elsewhere (`/help/autoban`, but `/help/administration/autoban` for its panel). Paths that come from the command or the feature would leave the redirects table as the only list of old URLs.
    - Proposal (B): a command's page is `/help/<feature>/<its words>` (`/help/custom-commands/command/remove`, `/help/emoji/restrict`), the feature's own command (its panel: `autodelete`, `ticket`, `quickrank`, `panel`, `autoban`, `messages`) is `/help/<feature>`, and a feature's other pages are `/help/<feature>/<topic>`. `<feature>` is the feature's name in kebab case (one place, on the `Feature`). Commands lose `docs.path`; the registry gives each its path when the feature registers it, and docs markup, `help/catalog.ts` and the examples name a command by its name or object, not by its path. Removed-command notices get no page (a command that only answers needs none). Every path that moves gets a `redirects.json` entry, written once by a script from today's registry; from then on that table is the only list of old URLs, and a test checks each target exists. About 40 of the 160 commands move (games from `/help/fun/…` to `/help/games/…`, the `customcommands/quotes` and `test`/`owner` pages, `/help/time`, `/help/sendmsg`, …). It changes the docs registry and how DG names pages, so it waits for D's docs restructuring (§3 sitegen, §4 DG renderers).
- **The fake Discord's route labels are written as strings in tests** (`helpers.ts` `ROUTES`, `wire.ts` `WIRE_ROUTES`, `protocol.ts` `MESSAGE_ROUTES`, inline literals). The fake's handlers are keyed by the route table's `RouteKey` now; the tests' labels could be typed as `RouteKey` too.
- **Setters that hand data to modules:** `setCommandIds` and `setCommandIdRefresh` (`slash-mentions.ts`: the slash-mention ids, read when any text is rendered). The bot could pass them in where it builds the module (More #1).
- **The Prometheus metrics are module functions** (`gameEnded`, `retentionDeleted`, `restResponse`, …) over one registry: the features and jobs import them directly. A metrics object made in `createBot` would let tests read a process's counts without `/metrics`, but nothing needs that yet.

# Full pass: every file

The lists above come from searches, so they miss what no search finds. Once a session's
current items are done, it reads every file in its share (below), whatever its state, and
fixes what it finds there. Example: `observability/log.ts` parses `JOURNAL_STREAM` itself
(`js.split(":")`, `js` for a name) instead of `env.ts` giving `{ dev, ino }`. It checks the
journal with `fstat` on import, and it calls a process index `shard` (`setLogShard`, the
`shard=` field). None of that is listed above.

For each file, check:

- **Organization:**
    - Is the file where it belongs, and should it exist (merge, split, move)?
    - Is its code in the right layer? Look for behaviour a lower layer should own and helpers
      that know a feature, and for features reaching into another's internals or the
      framework's.
    - Leaky abstractions: callers that must know how something works inside (call order,
      a field to set first, a format to build by hand).
    - Cohesion: one job per file and per function. Code that changes together lives
      together.
    - A file reads top-down: what it exports first, its helpers after.
- **Naming:** the file and every name in it, against `plans/naming.md`. Units in names
  where a number has one (`timeoutMs`, `ageDays`).
- **Typed structures instead of string hacks:**
    - strings that are parsed, split, concatenated or regex-matched to carry structure
    - sentinels (`"ERNOID"`, `-1` for unknown, `""` for none)
    - boolean parameters, and positional parameters that travel together (make them one
      object)
    - optional fields that are really a union, and bags of options where only some
      combinations are valid
    - `as`, `!`, `any`
    - types written by hand that a source already has (`discord-api-types`, a schema, a
      table definition)
- **Duplication:** code, rules, formatting and parsing that another file already has; facts
  kept in two places ("Parallel sources of truth"); the standard library or a dependency
  done again by hand.
- **Readable code:**
    - confusing ternaries (nested, or long), overcomplicated lines
    - deep nesting where an early return would do
    - flag variables
    - long `if` chains that are a table
    - clever one-liners
    - magic numbers and strings with no name
- **Needless code:**
    - dead code, unused parameters, exports and options
    - wrappers that only forward, abstractions with one user and no reason, settings
      nothing changes ("for later")
- **API shape:**
    - functions that do more than their name says (a getter that writes or fetches, a check
      that also reports)
    - arguments that are mutated
    - inconsistent return conventions (throw vs `undefined` vs a result)
    - work done on import, and setup that must happen in a certain order
- **State and lifetime:**
    - module-level mutable state
    - stored values that could be computed
    - timers, listeners and collectors with no clear owner or cleanup
    - ad hoc locks and queues
- **Errors and async:** swallowed errors, catch-alls, errors as strings, unawaited promises,
  and inconsistent ways of reporting the same kind of failure.
- **Logging and metrics:** consistent messages, fields and levels; one name per thing.
- **Comments:**
    - useless ones (restating the code)
    - misleading or out-of-date ones
    - history
    - commented-out code
    - TODOs with no plan
    - anything else against `plans/naming.md`
- **Tests:**
    - They test what the file promises, through shared helpers, not by copying them or
      reaching into internals.
    - Each has a clear name and one thing it checks.
    - No expected values computed with the code under test's own logic.
    - No snapshots nobody can review.
- **Docs that describe the file** (READMEs, plans, `CLAUDE.md`, header comments) still
  match it.

A file's share follows who owns its area. Scenario tests go with the feature they test; tests
with no single feature go to D.

- **A:** `src/edge`, `src/transport`, `src/observability`, `src/lib`, and `src/env.ts`,
  `launcher.ts`, `config.ts`, `paths.ts`. Also `scripts/`, `nix/`, `.github/`, `config/`,
  `assets/`, `tools/`, `website/`, the root config files, `README.md`, `CLAUDE.md`,
  `plans/` and `tests/edge`. Features: `channels`, `debug`, `emoji`, `logging`, `msgtools`,
  `pictest`, `speedrun`.
- **B:** the features `games`, `fun`, `styles`, `panels` and `help`, and all of `demo/`.
- **C:** `src/db`, `src/jobs`, `src/migrate.ts` and `migrations/`. Features: `autoban`,
  `autodelete`, `custom-commands`, `pinbottom`, `quickrank`, `settings`, `tickets`,
  `welcome`.
- **D:** `src/bot/framework`, `src/docs`, and the files directly in `src/bot` and
  `src/bot/events`, with `features/index.ts`. Also `tests/harness`, `tests/fixtures`,
  `tests/unit`, and the scenario tests of no single feature.

A session says in its report which files it read, so none is skipped.

## Left after C's pass

C read every file of its share. What it found and didn't fix, because the fix is in another
share or wants its own change:

- **Panels repeat the framework's job:** the accent colours (`WARNING`, `ON`) and a `warn`
  reply helper are written in 5 panels (tickets, quickrank, welcome, autodelete,
  panels/builder). Discord's 25-option select limit is a constant in several features
  (`custom-commands/message-menu.ts`, `autoban/panel.ts`, `quickrank/ranks.ts`). Both belong
  in the framework (D).
- **`framework/timers.ts`'s `timedEvent` takes a hand-written `parse`:** it could take a
  stored-json `Check` itself; the ticket timers and remindme pass one through `parse` (D).
- **A panel opened before a deploy that changes its stored state** breaks on its next
  render: stored element states have no version (tickets' are converted by the migration,
  others aren't).
- **Other features' tests spell the quickrank settings by hand** (`long-timers`,
  `dispatcher`): `tests/harness/quickrank.ts` has `quickrankSettings`.
- **`ticket-logs.test.ts` makes an uploads channel** and checks nothing is posted there;
  nothing stores one any more.

## Left after D's pass

D's share (framework, docs, the bot's own files, tests/harness, tests/unit, tests/fixtures) was read in full; these findings are left:

- **Framework:**
    - `design.ts` is a feature-level format (welcome, tickets, panels), not framework; it uses raw component and button style numbers throughout.
    - `runtime.ts` imports `guildSettings` from the settings feature (pass it in through `FrameworkDeps`), and `createFramework` is about 400 lines (the `DiscordFacade` could be its own file).
    - `duration.ts`'s slash errors are sentences while its text errors are codes.
    - `text.ts`' `TextRegistry` re-indexes `FeatureRegistry.text` for the dispatcher alone; `deleteAfter` keeps `runTextCommand` waiting until the delete.
    - `asking.ts` holds pagination too; `collectors.ts` holds only a factory for `events.ts`' `Collectors`.
    - `Arg.kind` is a free string compared to literals (`"words"` also stands for "takes the rest"); the snowflake pattern is written four ways in `args.ts`.
    - `layout.ts` and `message.ts` copy the row check and the reply reference; "This form is out of date" is worded twice (`interactions.ts`, `elements.ts`).
    - Long functions: `interactions.ts` `run`/`handleInteraction`, `elements.ts` `pressElement`.
- **Docs:**
    - `sitegen.ts` `generateSite` is about 230 lines, and its sidebar repeats the order of `help/catalog.ts`' categories.
    - A topic page's `summaries.usage` is a sentinel string; `DocsPage`/`RegisteredPage` could be a union of command and topic pages.
    - `markupToPlain` and the site's `siteText` are near-identical plain renderers; the SlashMention link renderer is copied in the Discord and site renderers.
- **Bot files:** `startBot` is about 185 lines, and two more `MessageCreate` listeners (autodelete) sit outside the dispatcher; `src/bot/events/` holds a periodic job (`activity.ts`) and a text fallback, not gateway events.
- **Tests:**
    - The framework unit harness is still written four times (`fwharness.ts`, `interactions.test.ts`, both wire-snapshot tests).
    - Throwaway databases are made four ways (start-bot, settings-storage, db-migrations, `framework/helpers.ts`).
    - The custom_id tree walk is written six times (fake-discord, its text.ts, layout.ts, panels.ts, the wire test).
    - `messageText`/`textOf`/`bodyText` are one function under three names.
    - `tests/harness/helpers.ts` and `tests/unit/framework/helpers.ts` are grab-bag names.
    - The fake Discord's interaction responses, channels and guilds are untyped (`any`), which forces casts in the tests.
    - The fixture's `fwtest fancyfail` duplicates `fwtest fail`.

# Confirmation pass

Surely once all of these are fixed there will be many more code uncleanliness issues to find. This could go on forever but eventually we will reach diminishing returns, at which point it is time to stop.

## Found in the confirmation pass (infrastructure, edge, observability, lib, games, fun, styles, website, nix)

The infrastructure side was fixed where it was small. What is left:

### Games, fun and styles

Fixed (each bug pinned first). Left on purpose:

- The styles errors panel writes `ip!styles errors …` from the prefix stored in its state: `ip!styles` is text-only, so `callOf` would give the same text, and naming the command object would need an import cycle (`styles/index.ts` ↔ `errors-panel.ts`) and a second stored shape for an owner-only sample that never redraws.

## Found in the second-opinion pass (B's and C's shares, read again by A)

Fixed where small (bugs pinned first). Left:

- **Framework (D):**
    - `requires.ts` `roleDisplay` prints `@@everyone` (pinned in fun.test.ts "@everyone is every member").
    - Three inline-code helpers differ from `naming.ts`' `code` (`autodelete/format-rule.ts` `inlineCode`, `custom-commands/panel.ts` and `quickrank/panel.ts` `code`); "first line, cut short" twice (`custom-commands/message-menu.ts` `snippet`, `quickrank/give.ts` `firstLine`).
    - The display name `nick ?? global_name ?? username` is written 5 times (autoban, welcome, quickrank, `dispatcher.ts`, `interactions.ts`).
    - `cantPost` (welcome) and `cannotPost` (pinbottom) are one check worded twice.
    - The custom-emoji regex twice (`panels/posted-message.ts`, `styles/images.ts`); features import `code`, `beforeCommand` and `FetchedButton` from framework files the index doesn't export.
    - `sensitive.ts` writes the attachment and content-scan flag bits as numbers; pictest names them from `discord-api-types` now.
    - The demo editor repeats `design.ts`' `SLOTS`, `"ipslot:"` and `"ipd1."`: the editor bundle can't import `design.ts` (it uses `node:zlib`).
- **Hand-written command names (rule 13)**, each blocked by an import cycle: `tickets/messages.ts`, `tickets/create.ts`, `custom-commands/panel.ts` ("`lists edit`").
- **Module-level state and timers:** `tickets/close.ts` `closing` and `tickets/create.ts` `opening`/`created` (each entry goes when its close or open ends, or after 30 s). Making them per-process means building the ticket panel, routes and hooks in a `tickets()` factory, but `settings/home.ts` and `debug/diagnose.ts` import the panel and its command statically: they would need to reach a feature's settings page and command through the feature list (D). `pinbottom/repost.ts` keeps its 5 s windows in a module map for the same reason: the panel's "post it at once" opens the window the message hook then honours (each entry goes when its window ends).
- **Performance:** the quickrank panel and Give a rank fetch each emoji over REST on every press: guild state (`transport/guilds.ts`) keeps only emoji ids, so it needs their name and animated flag, through `GuildLookup` (A, D).
- **Docs:** `/arg/role/multiple-found-fuzzy` repeats `multiple-found` (D's `args.ts` links it); `help/catalog.ts` `categoryAnchor` rebuilds the website's heading ids.

## Found in A's second full pass (A's share, round 2)

Fixed where small: the edge's mention cap now counts components v2 text, the proxy refuses
multipart parts other than `payload_json` and files, the gateway ping ignores shards with no
heartbeat yet, `botOutranks` uses `lib/role-order`, purge's and emoji unrestrict's wording
bugs, speedrun's plain-text footer and its crash on a guest's run, a VM test that counted
migrations from before the squash, and plans that no longer matched the code. Left:

- **Edge (A):**
    - The mention cap is keyed by the interaction token for interaction responses and follow-ups (`policy.ts` `m.params.channel ?? m.params.token`), so many interactions in one channel are never capped together. The fix needs each interaction's channel from INTERACTION_CREATE (the `InteractionTracker` sees it) handed to the policy.
    - Join and removal rules are decided twice, in `edge/guilds.ts` (`GuildCounter`) and `transport/guilds.ts` (`GuildState`).
    - `gateway.ts` `hello`: a process index with no shards (more processes than shards) says hello with none and fails later at `start`; it should be refused at hello.
    - With several bot processes, each one's @discordjs/rest limits only its own calls, so Discord's global limit isn't shared.
- **Transport (A):** `edge-gateway.ts` has `shardCount` and `getShardCount()` (@discordjs/core's interface) for one value, and `connect()` throws synchronously without a socket dir but returns a promise otherwise; channel `type` is a plain number, so `ChannelType.GuildText as number` is written in 5 features.
- **Routes:** `MatchedRoute.params` is a `Record`, which forces an eslint-disable in `policy.ts`; a `Map` would not.
- **Observability (A):**
    - `log.ts` `logCommand` is a command helper in the generic log module (its callers are the dispatcher and `framework/interactions.ts`).
    - `db-stats.ts` `USAGE_METRICS` leaves out `element_stale` and `error_hidden`, though `error_hidden`'s `_30d` rows are written; nothing ties it to `command-usage.ts`' lists. `interpunct_games_active` counts every element, not only games (renaming it breaks dashboards and rules). The configured-features counts have no quickrank or pinbottom (no `setupCounts`).
    - `report-error.ts` writes `first_seen`/`last_seen` as strings to bigint columns (its row type says string), and increments the count with a cast `knex.raw`; both want a Postgres run to change.
    - `lib/prometheus.ts`: `inc` is written in both Counter and Gauge, and a counter accepts a negative `by`.
- **Alerts (A, E3):** `ScrapeTargetDown` (`up{job!="interpunct"}`) also fires with `EdgeDown`; no alert reads the edge's `body` refusals.
- **Nix:** `dashboards.mts`' run-as-main check compares `import.meta.url` with a hand-built `file://` URL (`pathToFileURL` would escape it); `local-smoke.sh` doesn't set the module's bot-process count or the edge's mention cap.
- **Features (A):**
    - purge's Delete fetches 100 messages including its own question, so a count of 100 deletes 99; "Message limit must be between 1 and 100" has no period and says limit where the argument says count.
    - send reports a non-text channel with the permissions help; its old-name note writes `channels sendMany` by hand (rule 13).
    - emoji: restrict names the role as `@vip`, unrestrict as a mention; inspect with no roles doesn't say anyone can use it; the emoji CDN URL is built here and in `styles/images.ts`.
    - Audit log reasons differ: emoji writes `@name`, slowmode `set by <@id>` (a mention doesn't render there).
    - msgtools imports welcome's `memberMessageEditor` (one feature reaching into another); `write.ts` and `edit.ts` build the same "Message" input; `source.ts` says Read Messages for View Channel.
    - speedrun: `cut`'s comment says embed fields keep 2000 characters (a title keeps 256); `cardMessage` takes a boolean; two wordings of "not a category of this game"; `isPlace` re-checks what `arg.number({ integer })` and a range would.
    - logging's removed-command text says "interpunctbot" and "discord policy"; `renamed("settings logging", "log <enable/disable>")` points at commands that only say logging is gone.
    - `debug setautodeletelimit` accepts fractions and negatives (owner-only).
    - `diagnose` is plain text with headings where rule 6 wants a layout.
- **Tests:** channels.test.ts holds pinbottom's tests (C's); `tests/unit/edge/edge-metrics.test.ts` tests `interactions.ts` and `guilds.ts`; `security.test.ts` has a harness test and its own `POST_MSG`; the fake Discord's `effectivePings` reads `content` only, so it can't see a ping in a v2 Text Display (B).
