# General issues

## 2. Layout and naming

- **Module names overlap**: three `metrics.ts` (`observability/` for the bot process, `edge/` for the edge, `games/` for the games' counters, B).

## 3. God-files to split

- **`tests/harness/fake-discord/routes.ts`**: the REST routes are split out of the fake, but `installRoutes` is still one function of about 790 lines.

## 4. Duplication

- **Role-order maths twice; the permission-bit idiom about 8 times**; bot guild permissions in 3 places.
- **The same tiny helpers in many places:** markdown escaping in 3 or 4 variants, `manageBot` requires declared 8 times and written inline 21 times, `prefix + command` built 17 different ways. (`sleep` and `plural` have one copy each now; the demo keeps its own `sleep` and its ux-samples `plural`, B.)
- **The duration tokenizer is written twice.**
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
- **Overlapping test files:** `buttons-panels.test.ts` duplicates `button-games`; `message-tools` also covers `info` and `randomword`.
- **Wire snapshots are too big to review**: 12k and 9k lines. Render the components compactly.
- **The unit-test layout is inconsistent:**
    - The framework test harness is written 4 times.
    - `unit/harness/` holds tests _of_ the harness.

## 6. Tooling, CI and infra

- **The test harness copies the hardening flags**: `tests/harness/start-bot.ts` (edge, bot and launcher), `tests/harness/docs-dump.ts` and `tests/scenarios/registration-order.test.ts` pass `--disable-proto=delete` themselves instead of reading `nix/node-flags.json`. The launcher passes its own flags on to the bot processes, so the harness's are what they get.

# Naming issues

## 2. Cryptic abbreviations

- **`Msg`, `md`, `cdn`, `fits`, `none`, `place`, `split`, `square`, `fire`, `label`** are exported from framework or feature modules. Short generic exports read badly at the import site.

## 3. Names that say the wrong thing

- **`common.ts` (×2: `styles/`, `msgtools/`)**: grab-bag file names.
- **`kind: "words"` on `channelByName`**: used as a behaviour flag, not a docs kind.

## 4. The same name for different things

These exported names are defined more than once with different meanings:

| Name             | Defined | Notes                                        |
| ---------------- | ------- | -------------------------------------------- |
| `escapeMarkdown` | 2×      | different rules; one shadows the framework's |

## 5. Spelling and casing inconsistencies

- **`new…` and `make…` beside `create…`:** the games' `make…` functions.

# More issues

## Checked with grep

1. **Global mutable state and setup on import.** Mostly done: the bot is built once at startup (`src/bot/app.ts`, `createBot` then `startBot`) and passed in, nothing connects or registers on import, and the `set…` injectors and the tests' `vi.mock` workarounds for them are gone. Still module-level: the log, the metrics and usage registries, the docs registry, the slash-mention ids, and the autodelete pause denials.

2. **The injected clock is bypassed.** `ctx.now()` is used 40 times. In features, `Date.now()` is left only in `pictest/index.ts` (link expiry and the 15-minute watch), whose raw gateway handlers have no ctx and which runs only against real Discord. Elsewhere in `src/`, `Date.now()` is common in code that isn't feature code, so timer tests depend on wall-clock time. Games, fun commands and custom command lists draw from `ctx.random()`; only the error codes (`framework/errors.ts`) use `Math.random()`, as identifiers.

## Not checked yet, but worth a pass

3. **Function size and complexity.** The god-files were flagged, but not long functions inside otherwise reasonable files. Examples include the ~150-line `interactions.ts run()`, `installRoutes()` (about 790 lines, `tests/harness/fake-discord/routes.ts`), and `editor.ts` screens. Functions with many positional or boolean parameters fall in the same category. An eslint `max-lines-per-function` / `complexity` report would list them.

4. **Type design.** The review looked at casts and `any`. It didn't look at:
    - optional (`?:`) used where `| null` is meant;
    - bags of optional fields that should be tagged unions (`HelpData.examples` is one known case);
    - `string` where a branded type such as `Snowflake`, `GuildId` or `DocsPath` would stop mix-ups;
    - `Record<string, …>` that should be a `Map`.

5. **Performance and resource hygiene.** Checked: the settings cache, collectors and in-memory timed events are bounded or expire, hot paths read cached settings, the startup reconciliation and timed-event cancels are batched, and the retention deletes use indexes. Left:
    - `games/random-word/` keeps every trophy winner's count in a map until a restart (by design, but unbounded).
    - db-stats reads the settings JSON of every server that set something (custom commands, autodelete rules) every 15 minutes to count features. A SQL count per feature needs the JSON functions of both SQLite and Postgres; the better fix is "each feature says what it counts" (Left after C's pass).

6. **Discord markdown to HTML twice.** The website draws Discord with the demo's `discord.css` now, but `demo/ui/markdown.ts` and `src/docs/site/html.ts`'s `discordMarkdownToHtml` still both parse Discord markdown (the website's reads DG markers and plain `@names`, the demo's Discord ids). Replacing the help pages' hand-written examples (`{ExampleUserMessage}`, `{ExampleBotMessage}`) with recorded example flows would leave one.

7. **Large generated files in git:** the wire snapshots (section 5). (The dashboards are built from `nix/monitoring/dashboards.mts`; the random word list is plain text, `words.txt`.)

8. **Determinism and isolation in tests.** Tests that depend on run order, random inputs without seeds, and temporary directories that aren't cleaned up.

# Parallel sources of truth

Code that rebuilds, guesses or re-checks something another part of the program already
knows. Each one wants a single source that the others read, not a check that they agree.

- **The docs refer to commands and pages by strings, and a drift check catches mismatches.**
    - `help/catalog.ts` lists topics by docs path and command name, and a page's `panel` names a settings area by string. `src/docs/drift.ts` checks after the fact that each exists (it imports `settings/home` and `help/catalog` to do it). Links between pages and `{Command|…}` references are checked when the docs registry is built.
- **Command calls written by hand in messages:** `` `${prefix}emoji unrestrict ${id}` `` (`emoji/index.ts`), the `lists` texts (`custom-commands/texts.ts`), `purge`, `minesweeper`'s usage line, `styles`, and `channels sendMany has been renamed` (`channels/send.ts`). A renamed command leaves them wrong, and they always show the text form, even to someone using slash commands. They want a framework helper that formats a call to a `Command` with arguments, in the form the person uses.
- **Help paths are written per command** (`/help/customcommands/quotes/remove` for `command remove`, `/help/channels/slowmode/set`). Each feature picks its own hierarchy, and a feature's panel page sits elsewhere (`/help/autoban`, but `/help/administration/autoban` for its panel). Paths that come from the command or the feature would leave the redirects table as the only list of old URLs.
    - Proposal (B): a command's page is `/help/<feature>/<its words>` (`/help/custom-commands/command/remove`, `/help/emoji/restrict`), the feature's own command (its panel: `autodelete`, `ticket`, `quickrank`, `panel`, `autoban`, `messages`) is `/help/<feature>`, and a feature's other pages are `/help/<feature>/<topic>`. `<feature>` is the feature's name in kebab case (one place, on the `Feature`). Commands lose `docs.path`; the registry gives each its path when the feature registers it, and docs markup, `help/catalog.ts` and the examples name a command by its name or object, not by its path. Removed-command notices get no page (a command that only answers needs none). Every path that moves gets a `redirects.json` entry, written once by a script from today's registry; from then on that table is the only list of old URLs, and a test checks each target exists. About 40 of the 160 commands move (games from `/help/fun/…` to `/help/games/…`, the `customcommands/quotes` and `test`/`owner` pages, `/help/time`, `/help/sendmsg`, …). It changes the docs registry and how DG names pages, so it waits for D's docs restructuring (§3 sitegen, §4 DG renderers).
- **The fake Discord's route labels are written as strings in tests** (`helpers.ts` `ROUTES`, `wire.ts` `WIRE_ROUTES`, `protocol.ts` `MESSAGE_ROUTES`, inline literals). The fake's handlers are keyed by the route table's `RouteKey` now; the tests' labels could be typed as `RouteKey` too.
- **Setters that hand data to modules:** `setCommandIds` and `setCommandIdRefresh` (`slash-mentions.ts`: the slash-mention ids, read when any text is rendered) and `setLogProcess` (`observability/log.ts`). Each is a value the bot could pass in where it builds the module (More #1).
- **Observability state set up by a call at startup:** `startUsage` (`command-usage.ts`: the process index, counted only once started), `answerStatsRequests` (`stats-ipc.ts`: `allProcessCounts` throws before it), and the metrics registry. The features call their module functions (`countEvent`, `allProcessCounts`, `gameEnded`) directly; an object built in `createBot` and reached through the ctx would make the order explicit.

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
  stored-json `Check`, as the ticket timers now read their payloads; `fun/remindme.ts` still
  casts by hand (D, B).
- **A panel opened before a deploy that changes its stored state** breaks on its next
  render: stored element states have no version (tickets' are converted by the migration,
  others aren't).
- **Two "and" lists:** `lib/text.ts` `humanList` (Oxford comma) and quickrank's `andList`
  (none). Merging them changes visible text.
- **Other features' tests spell the quickrank settings by hand** (`long-timers`,
  `dispatcher`): `tests/harness/quickrank.ts` has `quickrankSettings`.
- **`ticket-logs.test.ts` makes an uploads channel** and checks nothing is posted there;
  nothing stores one any more.
- **Games:** the retention metric's label is `games` though it counts elements; the random
  word trophies map and `pause.ts` are module-level maps (B).

## Left after D's pass

D's share (framework, docs, the bot's own files, tests/harness, tests/unit, tests/fixtures) was read in full; these findings are left:

- **Framework:**
    - `design.ts` is a feature-level format (welcome, tickets, panels), not framework; it uses raw component and button style numbers throughout.
    - `runtime.ts` imports `guildSettings` from the settings feature (pass it in through `FrameworkDeps`), and `createFramework` is about 400 lines (the `DiscordFacade` could be its own file).
    - `duration.ts` tokenizes text and slash durations with two loops, and its slash errors are sentences while its text errors are codes.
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

- Trivia ends its answer window with its own `setTimeout`: the collector is started before the bot adds the answer reactions (so no early answer is missed), and the window starts once they're there. The collector's `time` counts from its start; a collector whose time starts later (`Collector.endIn(ms)`, `framework/events.ts`) is a framework change (D).
- The styles errors panel writes `ip!styles errors …` from the prefix stored in its state: `ip!styles` is text-only, so `callOf` would give the same text, and naming the command object would need an import cycle (`styles/index.ts` ↔ `errors-panel.ts`) and a second stored shape for an owner-only sample that never redraws.

## Found in the second-opinion pass (B's and C's shares, read again by A)

Fixed where small (bugs pinned first). Left:

- **Framework (D):**
    - `requires.ts` `roleDisplay` prints `@@everyone` (pinned in fun.test.ts "@everyone is every member").
    - Three inline-code helpers differ from `naming.ts`' `code` (`autodelete/format-rule.ts` `inlineCode`, `custom-commands/panel.ts` and `quickrank/panel.ts` `code`); "first line, cut short" twice (`custom-commands/message-menu.ts` `snippet`, `quickrank/give.ts` `firstLine`); `tickets/disable.ts` writes the answer expiry ("5 minutes") by hand.
    - The display name `nick ?? global_name ?? username` is written 5 times (autoban, welcome, quickrank, `dispatcher.ts`, `interactions.ts`).
    - `cantPost` (welcome) and `cannotPost` (pinbottom) are one check worded twice.
    - The custom-emoji regex twice (`panels/posted-message.ts`, `styles/images.ts`); features import `code`, `beforeCommand` and `FetchedButton` from framework files the index doesn't export.
    - `sensitive.ts` writes the attachment and content-scan flag bits as numbers; pictest names them from `discord-api-types` now.
    - The demo editor repeats `design.ts`' `SLOTS`, `"ipslot:"` and `"ipd1."`: the editor bundle can't import `design.ts` (it uses `node:zlib`).
- **Hand-written command names (rule 13)**, each blocked by an import cycle: `tickets/messages.ts`, `tickets/create.ts`, `custom-commands/panel.ts` ("`lists edit`"), `help/panel.ts` ("/help").
- **Four features export a different `panelCommand`** (autodelete, custom-commands, panels; welcome's is `messagesCommand` now).
- **Visible wording left as is:**
    - Game refusals disagree on a final period; game-over lines differ per game (`Players: X <@>, O: <@>`, `Winner:`, `won.`, "Tie!" / "Tie"); `lobby.ts` "Error! Unsupported …".
    - `remindme` says PMs, and `lists list` in DMs has its own old text.
    - The styles "only the errors topic takes an error kind" is a `reply`, not a `fail`.
    - The calculator's minus label is "-" while its docs say "−".
- **Stored shapes:** `tickets/panel.ts` `staffRoles` regex-parses the stored ping text for role ids; panels' saved-panel select values are `"g:"`/`"u:"` + name.
- **Sentinels:** `ctx.guilds.botUserId ?? ""` renders `<@>` (`fun/eval.ts`, `styles/text.ts`); battleship's `SHIPS[0]` placeholder and `ship === 0`; random word's bot trophies under `"MEMEME"`; `goi.json`'s type is written by hand and not checked.
- **Module-level state and timers:** `pinbottom/repost.ts` `lastPosted` (never pruned) and one unowned real-time `setTimeout` per throttled message; `quickrank/reactions.ts` `waiting`; `tickets/close.ts` `closing`; `tickets/create.ts` `opening`/`created`; `db/guild-deletion.ts` `timers`/`queues`/`sweepTimer`; `jobs/retention.ts`' purge timers; the usage counters (`command-usage.ts`, already under "Observability state set up by a call at startup").
- **Errors swallowed into one message:** `custom-commands/message-menu.ts` (any failure is "can't send messages there"), `tickets/panel.ts` → `CANT_MAKE` (3 places), quickrank's emoji fetches and announcement edit.
- **Performance:** the quickrank panel and Give a rank fetch each emoji over REST on every press; `demo/server.ts` `state()` re-reads every flow file on each state push.
- **Small bugs:** `rank @m sub--5` parses as −5 minutes; `pinbottom/panel.ts` `deleteLastCopy` can race an in-flight repost; the autoban panel can remove only the first 25 words; a panel link button with a bad URL points to a `/invalid-url` docs page that doesn't exist; `panels/send.ts` puts a saved panel's name in `raw()` unescaped; the demo's runner skips `noteOpenedModal` for `"wait": false` steps, and the page templates typed text with side 0's names whatever the side.
- **Docs:** three quickrank error pages no code shows (`/errors/quickrank/name/…`, `emoji-already-used`); `/arg/role/multiple-found-fuzzy` repeats `multiple-found` (D's `args.ts` links it); `help/catalog.ts` `categoryAnchor` rebuilds the website's heading ids.
- **Positional and boolean parameters:** `db/stored-json.ts` `readStored` (5, the last a sentinel guild `"0"`), `games/battleship/old-boards.ts` `mine`, `panels/builder.ts` `message(…, fancy)`/`post(…, copy)`, `help/panel.ts` `content(s, shared)`.
- **Duplication left:** trivia repeats `play.ts`' `missingPermission`; `demo/ui/playback.ts` re-implements the runner's `pick` and `expand`; the demo's purge sample copies `channels/purge.ts`' rules; the bot's name is hard-coded three times in the demo editor and page.
- **Tests:** `settings.test.ts` holds emoji and role-argument tests; "autoban runs before the welcome message" is tested twice; `gamelib.test.ts` and `rules-bugs.test.ts` overlap; games-wire's "with fun turned off" fails when run alone (slash ids not loaded yet); debug commands are tested in games-wire; autodelete's `storedRules`, `waitForDelete` and quickrank's bot-role update payload are copied between files.
