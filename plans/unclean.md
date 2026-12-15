# General issues

## 4. Duplication

- **The framework's permission checks** (`roles.ts`, `mentions.ts`, `text.ts`, `requires.ts`) still write the bit test by hand; the features use `lib/permissions.ts` `hasPermissions` and the role order of `lib/role-order.ts` (D).
- **Raw numbers where `discord-api-types` has names**: `framework/design.ts` types its design JSON with Discord's component numbers as literal types (the design code's format), and `panels/posted-message.ts` compares them (D, B).

## 5. Tests

- **About 110 fixed sleeps are left in the scenario tests** (each share's own; the ticket timers C's). Waits for the bot to finish a text command use `discord.barrier(channel)` (conversation.ts `postsAnswering`) now. Most of the rest are windows in which a test asserts that nothing happens (no barrier exists for reactions, restarts or timers); the long ones that aren't: `usage`/`games-usage`' waits for the usage flush (no event says it ran), and the ticket autoclose/delete timers (`ticket-create`, `ticket-commands`, `tickets`: real-time 1–3.5 s, their files don't run at a `timerScale`).

# More issues

## Checked with grep

1. **Global mutable state and setup on import.** Mostly done: the bot is built once at startup (`src/bot/app.ts`, `createBot` then `startBot`) and passed in, nothing connects or registers on import, and the `set…` injectors and the tests' `vi.mock` workarounds for them are gone. The usage counters (`UsageCounts`, `bot.usage`; features count with `ctx.count`), the ip!stats IPC (`ProcessStats`) and the retention timers (`startRetention`) are objects made at startup now. Still module-level: the log (its process tag is set first thing by each entry point) and the Prometheus registry and its metrics (`observability/bot-metrics.ts`, `db-stats.ts`'s gauges: process-wide, and counting before `startMetrics` serves them is harmless): kept (A). The docs registry is built by `createFramework`. The slash-mention ids (`slash-mentions.ts`) and the app emojis' ids (`app-emojis.ts`) stay module-level (D, kept): `slashMention()` and the docs renderers turn a command into `</name:id>` when the text is built, often at module level or in a DG renderer with no ctx, so passing the ids in would reach every place text is made; resolving them when a message is sent instead would make the text-length checks measure a placeholder, not the sent text. One process has one application, so there is only ever one set. The database's (C): the connection (`db/connection.ts`, made on first `db()`), `GuildRow`'s settings cache and its in-flight loads (`guild-row.ts`), and stored-json's set of problems already reported; one process has one of each, and tests reach them only through a bot process, so they stay until something needs two. `startStats` returns its stop now (the bot stops it on shutdown).

2. **The injected clock is bypassed (kept).** `ctx.now()` is used 40 times. In features, `Date.now()` is left only in `pictest/index.ts`'s raw gateway handlers (link expiry and the 15-minute watch; A): they have no ctx, and the runtime's clock is `Date.now` itself, so a clock passed in would be the same function; pictest runs only against real Discord. Elsewhere in `src/`, `Date.now()` is common in code that isn't feature code, so timer tests depend on wall-clock time. Games, fun commands and custom command lists draw from `ctx.random()`; only the error codes (`framework/errors.ts`) use `Math.random()`, as identifiers.

## Not checked yet, but worth a pass

3. **Function size and complexity.** eslint holds `src` and `demo` at 150 lines per function and complexity 30 (`eslint.config.mjs`), outside the framework, the docs, the bot's own files (`src/bot/*.ts`) and tests. Lower both as functions are split. Over 100 lines or complexity 25, under the rule: `db/guild-deletion.ts` `createGuildDeletions` (148; C, kept: a closure factory whose functions share its per-guild timers and queues), `panels/builder-view.ts` `renderMessage` (118) (B), `demo/flow/modal-answers.ts` `modalAnswers` (119), `demo/main.ts` `runDemo` (105) and an arrow function in `demo/ui/editor/canvas.tsx` (107), and the most complex `canvas.tsx` `slotSpan` (29), `demo/flow/format.ts` `describeStep` (28) and `demo/flow/runner.ts` `start` (27) (B). Outside the rule (D): `discord-facade.ts` `createDiscordFacade` (302 lines, one small method per Discord call), `embed.ts`'s formatter (complexity 27) and `feature.ts`'s constructor (26).

4. **Type design.** Checked outside the framework, the docs and the harness: the flow runner's step result and the demo editor's fields are tagged unions, game command specs take the framework's `CommandDocs`, and earlier passes typed the style samples' route, the help panel's place, panels' saved-panel values, the games' button names, battleship's ships and the config file. `?: … | null` left there means three states (not loaded, none, a value: `transport/guilds.ts` `systemChannelId`) or a Discord or database shape; the `Record`s keyed by data are stored JSON read through null-prototype objects. Left:
    - **Branded ids:** `src/lib/snowflake.ts` has `GuildId`, `ChannelId`, `UserId`, `RoleId` and `MessageId`. They are branded where they enter: the ctx, `GuildState`'s views, the facade's responses, the argument parsers, stored-json's `snowflake.*` checks, the gateway payloads feature hooks and collectors get (`framework/payloads.ts`), an entity select's ids (`ctx.input.channels`, `roles`, `users`, `mentionables`) and, in features, the bot's own custom_id parts and string-select options. `GuildLookup` and the features whose settings hold ids take them. `DiscordFacade` and `GuildState` take them too (GuildState brands the gateway's ids in its event handlers; app.ts brands the stored server ids `src/db` gives it). Left: features with no stored ids (debug, logging, speedrun, games, …) and `src/db` take `string`; `edge/` keeps plain strings on purpose (it only counts and caps by id, and passes no id from one kind to another).
    - **No version for stored element states (D, kept):** an element can give the framework a stored-json check (`ElementDef.state`; rock paper scissors, the calculator and the autodelete, quickrank and tickets panels do), and a row that doesn't fit is redrawn from the element's home page where it has one. A framework-wide version would need a column on the elements table and every row migrated, for a case no element has yet: a change of meaning rather than shape. An element that ever needs one can keep a version field in its own state and read both forms with its check (`oneOf`), as the checks already do for older forms.
    - **`transport/guilds.ts` `Guild` stays as it is (A, decided):** its name, owner and member count are optional because READY lists unavailable guilds without them; one object is updated in place as a guild comes and goes (so a union would mean replacing it on each change), and the accessors already answer undefined for an unknown value.

5. **Performance and resource hygiene.** Checked: the settings cache, collectors and in-memory timed events are bounded or expire, hot paths read cached settings, the startup reconciliation and timed-event cancels are batched, and the retention deletes use indexes. Left:
    - `games/random-word/` keeps every trophy winner's count in a map until a restart (B, kept: by design, and its help says trophies last until a restart; unbounded).
    - db-stats reads the stored settings of every server that set something every 15 minutes to count features (each feature says how, `Feature.setupCounts`). Kept (A, decided): it is one query in one process, over the servers that changed a setting only, and a SQL count per feature would need each feature's stored shape written twice, in SQLite's and Postgres's JSON functions.

6. **Examples without a recording (D).** A command's page shows what the bot answers only from an example flow (`demo/flows/examples/`, recorded by `help-site.test.ts`); without one it lists what to type. Not recorded: the speedrun.com commands, `play`, `inspireme` and `trivia` call outside services the fake doesn't stub; `time`, `remindme`, `stats`, `about` and `userinfo` show the time; `editmsg`, `updatemsg` and `viewmsgsource` need a message link, which flows can't write yet.

7. **Determinism and isolation in tests (D).** Four full runs with `--sequence.shuffle.tests` (seeds 4242, 7, 11, 23) found 17 tests that relied on earlier tests in their file; all are fixed, and the last run passed. `data-deletion-reconcile`'s suite is `{ shuffle: false }` on purpose (steps of one bot's life, starting from what it did at startup). Within a file, tests share one bot and one fake Discord, so a check that counts every call or row of a kind (not this test's) can still be wrong after another test; filter by this test's channel, guild or mark. Worth an occasional shuffled run.

# Parallel sources of truth

Code that rebuilds, guesses or re-checks something another part of the program already
knows. Each one wants a single source that the others read, not a check that they agree.

- **The docs refer to commands and pages by strings, and a drift check catches mismatches (D).**
    - `help/catalog.ts` lists topics by docs path and command name, and a page's `panel` names a settings area by string (a catalog topic's `panel` is the settings feature's `Area` type). `src/docs/drift.ts` checks after the fact that each exists (it imports `settings/home` and `help/catalog` to do it); paths that come from the feature (Help paths, below) would leave it only the command names. Links between pages and `{Command|…}` references are checked when the docs registry is built.
- **Help paths are written per command** (`/help/customcommands/quotes/remove` for `command remove`, `/help/channels/slowmode/set`). Each feature picks its own hierarchy, and a feature's panel page sits elsewhere (`/help/autoban`, but `/help/administration/autoban` for its panel). Paths that come from the command or the feature would leave the redirects table as the only list of old URLs.
    - Proposal (B): a command's page is `/help/<feature>/<its words>` (`/help/custom-commands/command/remove`, `/help/emoji/restrict`), the feature's own command (its panel: `autodelete`, `ticket`, `quickrank`, `panel`, `autoban`, `messages`) is `/help/<feature>`, and a feature's other pages are `/help/<feature>/<topic>`. `<feature>` is the feature's name in kebab case (one place, on the `Feature`). Commands lose `docs.path`; the registry gives each its path when the feature registers it, and docs markup, `help/catalog.ts` and the examples name a command by its name or object, not by its path. Removed-command notices get no page (a command that only answers needs none). Every path that moves gets a `redirects.json` entry, written once by a script from today's registry; from then on that table is the only list of old URLs, and a test checks each target exists. About 40 of the 160 commands move (games from `/help/fun/…` to `/help/games/…`, the `customcommands/quotes` and `test`/`owner` pages, `/help/time`, `/help/sendmsg`, …). It changes the docs registry and how DG names pages, so it waits for D's docs restructuring (§3 sitegen, §4 DG renderers).
- **Setters that hand data to modules (D, kept):** `setCommandIds` and `setCommandIdRefresh` (`slash-mentions.ts`) fill the module-level slash-mention ids; why they stay is in More #1.
- **The Prometheus metrics are module functions (A, kept: nothing needs it yet)** (`gameEnded`, `retentionDeleted`, `restResponse`, …) over one registry: the features and jobs import them directly. A metrics object made in `createBot` would let tests read a process's counts without `/metrics`.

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
- **D:** `src/bot/framework`, `src/docs`, and the files directly in `src/bot` (and the
  former `src/bot/events`), with `features/index.ts`. Also `tests/harness`, `tests/fixtures`,
  `tests/unit`, and the scenario tests of no single feature.

A session says in its report which files it read, so none is skipped.

## Left after C's pass

C read every file of its share. What it found and didn't fix, because the fix is in another
share or wants its own change:

- **`framework/timers.ts`'s `timedEvent` takes a hand-written `parse` (D):** it could take a
  stored-json `Check` itself; the ticket timers and remindme pass one through `parse`.

## Left after D's pass

D's share (framework, docs, the bot's own files, tests/harness, tests/unit, tests/fixtures) was read in full; these findings are left (D):

- **Framework:**
    - `design.ts` is a feature-level format (welcome, tickets, panels), not framework; it uses raw component and button style numbers throughout.
    - `text.ts`' `TextRegistry` re-indexes `FeatureRegistry.text` for the dispatcher alone; `deleteAfter` keeps `runTextCommand` waiting until the delete.
    - `Arg.kind` is a free string compared to literals (`"words"` also stands for "takes the rest"); the snowflake pattern is written four ways in `args.ts`.
    - "This form is out of date" is worded twice (`interactions.ts`, `elements.ts`).
    - `message.ts` re-exports markup's `Text`, `markup`, `raw` and `toText`, so files import them from two modules; dropping the re-export touches most features, so it waits for a quiet moment between the shares.
    - `response.ts`' `deleteAfter` is in milliseconds without saying so (`deleteAfterMs`); the rename touches `text.ts` and `interactions.ts` (other shares).
    - Design emojis go structure → `<a:name:id>` string → parsed back (`emojiString`, `wireEmoji`, `takeLinkRows`): `Button.emoji` taking `{ id?, name?, animated? }` would end the round trip; it changes the button builder every feature uses.
    - `design.ts`: `DesignReader.row` reads the first component's custom_id twice (`slotOf`, then by hand); `designLayout` repeats `flatMapParts`'s "a box left empty goes".
    - `input.ts`: `Input`'s constructor takes `selected, fields, resolved, selectType` positionally with placeholders; `SelectType` is written as a type and as a `literal(...)` list.
    - `runtime.ts` deletes a sensitive message, logs it and ignores `UnknownMessage` in the composition root; `SensitivePictures` could own that with the facade's delete.
    - `context.ts`' `NewChannel` has `type: number` and `parentId?: string`, and `Collect.reactions` takes an unbranded message id; the facade (A's) implements them.
    - `notices.ts`' `MovedTo` returns markdown, so 22 callers use `callMarkdown`; returning `Text` changes each feature's notice.
    - `naming.ts`' `commandRef` only forwards to `nameCommand`; its callers are in tickets, which could use `callOf(ctx, ticketCommand)`.
    - `asking.ts`' three buttons each cast a spread `Action<M>` to `button`'s spec.
    - `view.ts`' `wireViewFiles` only forwards to `wireFiles`; its callers include the facade (A's).
- **Bot core:**
    - `SlashCommandList` is a plain object built from the framework's two `Map`s, so slash-sync, sitegen and the site pages use `Object.entries` and `ownGet`; a `ReadonlyMap` would change the boot test's and fixtures' types too.
    - `interactions/responder.ts`: `sendInitial` takes `auto` as a positional boolean, `done`'s IIFE sets an outer `refused`, `this.initial!` after `sendRaw` checked it, and `delete()` builds the `@original` params by hand.
    - `app.ts` passes `guildState.has` to guild-deletion twice under two names (`inCache`, `present`); the reconciler is C's.
    - `ready-time.ts`' `since()` is a timestamp with 0 for "never ready"; `undefined` changes what `ip!info` shows before the first READY.
- **Docs:**
    - `sitegen.ts`' sidebar lists the help pages by path prefix in an order of its own, not `help/catalog.ts`' categories; deriving it changes the website's sidebar, so it waits for the help paths (paths from the feature would make a feature's pages one group).
    - `DocsPage`/`RegisteredPage` could be a union of command, topic and error pages (a command page's `summaries.usage` is the only optional part that says which).
    - `sitegen.ts` strips a leading `## ` heading from a rendered page with a regex; leaving the page's `{Title}` out when rendering would need the renderer to know the page's frontmatter title.
    - Each renderer reads its arguments its own way (`discord.ts`' `arg` throws on a missing one, `plain.ts`' `a` and the site's `raw`/`md` give `""`); one convention changes what a call with a missing optional argument shows.
    - `slashPlainText` cuts text over 100 characters to its first sentence, for slash descriptions; the help index and every website title and description go through it too (asked whether that's wanted).
    - `confirmMarkup`'s `call` returns a `[[Confirm{fn}]]` placeholder: a call nested in another's argument shows up in that argument's raw text, which the outer check reads, so it stays.
    - `sitegen.ts`' slash-description check and `tests/scenarios/boot.test.ts` check the same thing (no docs markup in a registered description): the first guards the build, the second the bot.
- **Tests:**
    - `tests/unit/framework/memory-db.ts` runs only the baseline migration, so its "real schema" is the baseline's.

## Left after B's second pass

B read its share again in full (games, fun, styles, panels, help, demo). Fixed: trivia and
Edit buttons read without casts, nested ternaries in the games and builder notes, paper
soccer's steps as a table, the help panel and battleship's `move` split by kind. Left:

- **Demo (B):** nine nested ternaries are left where the code runs only in a browser and no
  test reaches it: `app.ts` (a pane's empty text, a story row's side), `editor/canvas.tsx` (five: box layout, z-order, click handlers) and
  `editor/page.ts` (the palette's groups, the part selected after a delete). There is no
  browser test to pin them first (Playwright isn't a dependency and CI installs no
  browser); pure parts can move to a tested module the way `captions.ts` and
  `editor/controls.ts` did.

## Left after B's full pass (games)

B read every file of `src/bot/features/games/` (index, commands, docs, old-buttons,
play, game-metrics, `shared/*`, and each game's `game.ts`, `command.ts` and `rules.ts`,
battleship's `old-boards.ts` included) and the games' tests (`tests/unit/games/*`,
`button-games`, `games-*`, `battleship`, `reaction-games`, `random-word` scenarios).
Fixed: the board games' unused `turn`, one "This button doesn't do anything" answer, the
help page's Give Up line, rock paper scissors' Cancel refusal, infinite tic tac toe's
answer to someone outside the game, trivia's letter emoji and random word's trophies, and
a checkers test that couldn't fail. Left:

- **Framework (D):** `MAX_ROW_BUTTONS` isn't exported, so `shared/lobby.ts` `withRematch`
  writes 5 itself.
- **Games (B):**
    - `game-metrics.ts` `ENDS` keeps how each game ends apart from the game, typed
      `(state: never)` and cast back in `counted`; each game could export its own ending
      beside its state.
    - `shared/game-command.ts` imports `GameId` from `play.ts` (shared code depending on
      the picker); it could live in `shared/kinds.ts` beside `GameName`.
    - `play.ts` `Entry.launch` returns the string `"posted"` for a posted game.
    - The board games answer "You can't make that move." both out of turn and to someone
      outside the game (`shared/board-game.ts` `playPress`), where the other games say
      which (`turnOf`); tests pin today's text.
    - Only rock paper scissors and the calculator read their stored state through a
      `state:` check; the other games trust the row (battleship's boards cast it in
      `startedOf`).
    - The regional-indicator letter (`0x1f1e6 + i`) is written in trivia and battleship's
      `drawPlayerGrid`; battleship's `Seen` has `won?`/`reason?` that are one result, and
      `axisOf` reads any mode but "x" as "y".

## Left after B's full pass (fun, styles, panels, help)

B read every file of `src/bot/features/{fun,styles,panels,help}` and their tests:
`fun.test.ts`, `styles.test.ts`, `help-panel.test.ts`, `panel-buttons.test.ts`,
`panels-wire.test.ts` and the unit tests in `tests/unit/features` (`fun`, `panels`,
`panel-builder`, `styles-samples`). Fixed: award's two `shownName`s, the unused
parameter of the joke `notFound`, minesweeper's group check, the limits written as 25,
2000 and 4000, the styles selects' kind as any string, the styles panel's stored counts
without a check, a preview's role button with no role (KNOWN BUG, then fixed), and two
fixed sleeps in the tests (styles, panels-wire). Left:

- **Framework (D):**
    - `MAX_LABEL` (80) is in `framework/limits.ts` but not exported, so
      `panels/panel.ts` defines its own.
    - Discord's 100-character limit on a select option's label and value and on an
      autocomplete suggestion's name has no constant: `help/panel.ts` and
      `panels/builder-view.ts` write `100`.
    - The help panel's Share casts its container to `Block<never>`
      (`sharedLayout`): the share leaves out every button, but the type still carries
      the panel's messages.
- **No stored-state check:** the `/panel` builder (its state holds a design) and the help
  panel (`Page` is a union) are elements without `state:`. The help panel looks up a
  stored category id with `HELP_CATEGORIES.find(...)!`, so a help message stored before a
  category's id changed fails to render, and it has no `home` to redraw from.
- **Smaller:**
    - `fun/tools.ts` `color` takes any word as a hex code and builds the image URL by hand.
    - `fun/jokes.ts` `load` ignores every error deleting the command message, not only a
      missing permission.
    - `panels/panel.ts` `urlProblem` shows the URL parser's exception text to the member.
    - `styles/errors.ts` makes a user `"0" as UserId` to stand for "someone without
      Manage Server".
    - `panels/builder.ts`' `decode` and `editPicked` cast to `BuilderMsg` and to a
      per-message handler type: a correlated union TypeScript can't follow.

## Left after B's full pass (demo, harness)

Read in full: in `tests/harness`, `autodelete`, `conversation`, `docs-dump`, `dump-docs.cjs`,
`dump-registration.cjs`, `dump-renders.cjs`, `fake-discord-serve`, `fast-timers.cjs`, `games`,
`global-setup`, `latency`, `layout`, `no-network.cjs`, `node-flags`, `panels`, `quickrank`,
`route-names`, `slash-options`, `smoke`, `test-db`, `tickets`, and in `fake-discord/`
`text`, `routes/applications`, `routes/channels`, `routes/users`. In `demo/`: `editor-server`,
`fonts`, `main`, `static`, `worktree`, `features/ux-samples/*`, `flow/modal-answers`,
`flow/slash`, `flow/view`, `flow/wait`, `ui/captions`, `ui/share`, `ui/editor/checks`,
`ui/editor/compact`, `ui/editor/paths`; and in a second pass `fake-discord.ts`,
`fake-discord/{gateway,rest,protocol,actions,interactions,world}`, `demo/server.ts`,
`flow/{runner,format}`, `ui/{render,markdown}` and `ui/editor/{model,controls}`. Read for the
checklist but not line by line, being browser-only with no test: `ui/{app,playback}` and
`ui/editor/{page,canvas}`. Not read: the files D is splitting and `fake-discord/waiting.ts`/`start-bot.ts` (another change).

Fixed: Discord's types named from `discord-api-types` across the fake, the panels and ticket
harness and `slash-options` (renamed `subcommand`, `stringOption`, …); `guild.botRole` in place
of 18 searches by name; one overwrite parser in the channel routes; `layout.ts` without its
nested ternaries; the demo samples use the framework's exports; the editor's checks use
`limits.ts`; `--editor`'s port is checked. The second pass: the fake's gateway and REST name
Discord's opcodes, flags and error codes; the role setters go through `updateRole`; the flow
runner uses `guild.botRole`; `render.ts` draws each part once; the editor model finds a part
and its path in one walk (pinned first); the demo server reads the fake's typed fields. Left:

- **`games.ts` `savedGame`** parses an element's custom_id with its own regex
  (`#E|<kind>|<id>|<stage>|`); a parser from the framework would keep one copy of the format (D).
- **`autodelete.ts` `expectNotDeleted`** sleeps `waitMs` and then checks: a fixed-window negative
  check, as the flakiness list has.
- **The fake looks a user up across its guilds' members twice** (`routes/users.ts` GET
  /users/:user, `routes/channels.ts` POST /users/@me/channels): a `fake.userById`.
- **Two text forms of a message's controls:** `demo/flow/view.ts` `controlsText` and
  `tests/harness/layout.ts` `layoutText` each write buttons and selects as text, with different
  rules (link URLs and "(off)" on a section's button only in the harness's).
- **`demo/flow/slash.ts` `buildSlashOptions`** wraps the options back up with
  `path.indexOf(word)`, which finds the wrong level when a group and its subcommand share a name.
- **`demo/flow/modal-answers.ts` `modalAnswers`** is 120 lines of closures; the field values and
  the required check could be functions of their own.
- **`demo/ui/editor/compact.ts`** calls `JSON.stringify` `q` and indexes button styles by number.
- **`tests/harness/smoke.ts`** waits a fixed second after GUILD_CREATE: it runs against a
  deployed bot, which sends no test events.
- **The fake's facade and interactions (kept small while C changes them on fix-tests-c):**
    - `FakeDiscord.messageToApi` builds `mentions` and `mention_roles` with nested ternaries
      over regexes, and `pingsOf` repeats protocol.ts `effectivePings`' reading of
      `allowed_mentions.parse`.
    - Its fields are declared in three places (the top, mid-file `withholdReady`, and the
      interaction maps above `storeInteractionReplies`).
    - `Interactions.storeReply(id, data, loading, announce)` takes two positional booleans.
    - `waitForInteractionResponse` polls every 20 ms where an event would do.
    - `clickButton`, `chooseInSelect`, `submitModal` and `submitLabelledModal` each repeat
      "build the interaction, note its message, dispatch".
- **The demo UI (browser-only, no test):**
    - `ui/app.ts` keeps about twenty page settings as module `let`s (`me`, `channelKey`,
      `docked`, `phase`, …) and `ui/editor/page.ts` the document, selection and undo
      history (`past`, `pos`); one state object each would show what a render reads.
    - `page.ts` has about 40 casts, mostly `doc as MessageDoc` after an `isModal` check a
      type guard could carry.
    - Positional booleans: `copy(true)`, `changed("", true)`, `selectFields(c, pre, true)`.
    - `ui/editor/model.ts` numbers keys from a module counter.
    - `markdown.ts` `emojiUrl(id, animated, name)` takes them positionally.
- **The editor's gallery (10) and section-text (3) limits** have no constant in the framework's
  `limits.ts` (D): `model.ts`, `checks.ts` and `framework/layout.ts` each write them.
- **`wire.ts` `lines`** compares `c.body?.type === 4` (an interaction response's type) (D, with
  its split).

## Left after A's full pass

A read every file of its share: `src/edge`, `src/transport`, `src/observability`, `src/lib`,
`src/env.ts`, `config.ts`, `launcher.ts`, `launcher-flags.ts`, `paths.ts`, `scripts/`, `tools/`,
`.github/`, `config/`, `nix/`, `website/` (source), `plans/` (but this file), the root config
files, `README.md`, `CLAUDE.md`, and the features `channels`, `debug`, `emoji`, `logging`,
`msgtools`, `pictest` and `speedrun` with their tests. Fixed (bugs pinned first): malformed
process and shard counts in `env.ts`, fetchJson's errors holding what someone typed,
dashboards.mts' script check, `speedrun set` taking level categories and escaping inside a
code span, plans that no longer matched the code, and casts, sentinels and names along the
way. Left:

- **Features reaching into other features (D):** `debug/diagnose.ts` and `debug/storage.ts`
  import autodelete's and tickets' panel and storage, `debug/samples.ts` panels'
  `inertButton`, `src/bot/app.ts` `debug/restart`, and msgtools welcome's
  `memberMessageEditor`: they need a framework way to reach another feature's command or
  settings.
- **Repeated by hand (D/A):** the runner's permissions in a channel (`channels/send.ts`,
  `channels/slowmode.ts`, `msgtools/permissions.ts`) want a framework helper; emoji markup
  (emoji, quickrank, framework/design, app-emojis) and the emoji CDN URL (emoji,
  styles/images) want one lib helper; pictest's `ownerDocs` and debug's `hiddenDocs` build the
  same hidden-docs object; purge's progress timer is `lib/repeat-edits.ts` with a first delay
  it doesn't have.
- **Command names written by hand:** send's old-name note (an alias, which `callOf` can't
  name), speedrun set's `about`, pictest's `pictest refresh`/`link` (owner-only).
- **pictest's upload** fetches without a size limit or timeout (owner-only; `fetchBytes`
  would change its report).
- **`lib/discord-errors.ts` `isExpectedDiscordError`** is timed-event policy (C): its only
  caller is `jobs/timed-events.ts`.
- **`observability/report-error.ts`** stores a thrown non-Error object as "[object Object]";
  `background.ts`' `asError` text would change stored messages and fingerprints.
- **`lib/duration-format.ts`:** `durationFormat(Infinity)` gives "∞ years, NaN months, …",
  pinned as plain expected output; no caller passes Infinity.
- **`transport/edge-gateway.ts`** has both a `shardCount` getter and `getShardCount()`
  (@discordjs/core needs the method; the getter's callers are in `src/bot`).
- **`edge/gateway.ts`:** two hellos at once fail the second with "already have a bot process"
  instead of "hello twice" (the connection closes either way).
- **`nix/tests/local-smoke.sh`** runs one bot process where the module's default is two
  (two would also need `INTERPUNCT_TOTAL_SHARDS=2`); it needs root and a build to run.
- **`plans/framework.md`** keeps task tags (B1, G9, …) on purpose; only its facts were fixed.

# Confirmation pass

Surely once all of these are fixed there will be many more code uncleanliness issues to find. This could go on forever but eventually we will reach diminishing returns, at which point it is time to stop.

## Found in the confirmation pass (infrastructure, edge, observability, lib, games, fun, styles, website, nix)

The infrastructure side was fixed where it was small. What is left:

### Games, fun and styles

Fixed (each bug pinned first). Left on purpose (B):

- The styles errors panel writes `ip!styles errors …` from the prefix stored in its state: `ip!styles` is text-only, so `callOf` would give the same text, and naming the command object would need an import cycle (`styles/index.ts` ↔ `errors-panel.ts`) and a second stored shape for an owner-only sample that never redraws.

## Found in the second-opinion pass (B's and C's shares, read again by A)

Fixed where small (bugs pinned first). Left:

- **Module-level state and timers (C, kept until D's change):** `tickets/close.ts` `closing` and `tickets/create.ts` `opening`/`created` (each entry goes when its close or open ends, or after 30 s). Making them per-process means building the ticket panel, routes and hooks in a `tickets()` factory, but `settings/home.ts` and `debug/diagnose.ts` import the panel and its command statically: they would need to reach a feature's settings page and command through the feature list (D). `pinbottom/repost.ts` keeps its 5 s windows in a module map for the same reason: the panel's "post it at once" opens the window the message hook then honours (each entry goes when its window ends).
- **Performance (A, D):** the quickrank panel and Give a rank fetch each emoji over REST on every press: guild state (`transport/guilds.ts`) keeps only emoji ids, so it needs their name and animated flag, through `GuildLookup`.

## Found in A's second full pass (A's share, round 2)

Fixed where small: the edge's mention cap now counts components v2 text, the proxy refuses
multipart parts other than `payload_json` and files, the gateway ping ignores shards with no
heartbeat yet, `botOutranks` uses `lib/role-order`, purge's and emoji unrestrict's wording
bugs, speedrun's plain-text footer and its crash on a guest's run, a VM test that counted
migrations from before the squash, and plans that no longer matched the code. Then: the mention
cap counts an interaction's answers in its channel, each bot process takes its share of the
global REST limit, db-stats exports every usage metric, ScrapeTargetDown leaves the edge to
EdgeDown and ProxyRefusedBody alerts, purge deletes 100 at 100, send says when a channel isn't
a text channel, and setautodeletelimit takes whole numbers. Left (A):

- **Edge:**
    - Join and removal rules are decided twice, in `edge/guilds.ts` (`GuildCounter`) and `transport/guilds.ts` (`GuildState`).
    - `gateway.ts` `hello`: a process index with no shards (more processes than shards) says hello with none and fails later at `start`; it should be refused at hello.
- **Transport:** `edge-gateway.ts` has `shardCount` and `getShardCount()` (@discordjs/core's interface) for one value, and `connect()` throws synchronously without a socket dir but returns a promise otherwise; channel `type` is a plain number, so `ChannelType.GuildText as number` is written in welcome, tickets and the framework.
- **Routes:** `MatchedRoute.params` is a `Record`, which forces an eslint-disable in `policy.ts`; a `Map` would not.
- **Observability:**
    - `log.ts` `logCommand` is a command helper in the generic log module (its callers are the dispatcher and `framework/interactions.ts`).
    - `interpunct_games_active` counts every element, not only games (kept: renaming it breaks dashboards and rules).
    - `lib/prometheus.ts`: `inc` is written in both Counter and Gauge, and a counter accepts a negative `by`.
- **Nix:** `dashboards.mts`' run-as-main check compares `import.meta.url` with a hand-built `file://` URL (`pathToFileURL` would escape it); `local-smoke.sh` doesn't set the module's bot-process count or the edge's mention cap.
- **Features:**
    - send's old-name note writes `channels sendMany` by hand (rule 13); its bot mention falls back to `<@>`.
    - emoji builds the emoji CDN URL here and in `styles/images.ts`.
    - msgtools imports welcome's `memberMessageEditor` (one feature reaching into another); `write.ts` and `edit.ts` build the same "Message" input.
    - speedrun: `cardMessage` takes a boolean; two wordings of "not a category of this game"; `isPlace` re-checks what `arg.number({ integer })` and a range would.
- **Tests:** `tests/unit/edge/edge-metrics.test.ts` tests `interactions.ts` and `guilds.ts`; `security.test.ts` has a harness test (D's).
