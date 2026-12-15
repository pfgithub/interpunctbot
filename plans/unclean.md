# General issues

## 2. Layout and naming

- **Module names overlap**: two `mentions.ts`, and `games/metrics.ts` beside `observability/metrics.ts`.

## 3. God-files to split

- **`tests/harness/fake-discord/routes.ts`**: the REST routes are split out of the fake, but `installRoutes` is still one ~880-line function.

## 4. Duplication

- **Role-order maths twice; the permission-bit idiom about 8 times**; bot guild permissions in 3 places.
- **Hard-coded values instead of shared ones:**
    - Marker emoji ids instead of `MARKERS`.
    - Three different support-server links.
    - Hand-built `interpunct.info` URLs instead of `docsURL`.
- **The same tiny helpers in many places:** `sleep` in 11 places, `plural` with 4 different signatures, markdown escaping in 3 or 4 variants, `manageBot` requires declared 8 times and written inline 21 times, `prefix + command` built 17 different ways.
- **The duration tokenizer is written twice.**
- **Raw numbers where `discord-api-types` has names**: Discord error codes, plus channel, interaction and component type numbers.

## 5. Tests

- **About 120 fixed sleeps add up to about 117 s.** The worst is 35 s in `data-deletion-reconcile:187`, and several are 5 s or more. There's already an ad-hoc barrier (send a command, wait for its reply); make it a harness `discord.barrier(channel)`. Use `timerScale` for the long timer waits.
- **Helpers repeated across files:**
    - About 25 variants of the run-a-text-command helper.
    - About 8 copies of click-a-button-and-wait.
    - Component helpers (`rowsOf`/`buttons`/`idOf`) copied around.
    - `sub`/`str` option builders, the `POST_MSG` route constant, `sleep` and the bot's role by name: `tests/harness/helpers.ts` has them now, and five files use it; the rest still have their own copies.
    - Role positions set by hand 30 times, with a workaround to tell the bot.
- **The fake Discord is weakly typed**: about 36 `any`, untyped components, and an untyped `RecordedCall.body`.
- **Ticket tests are spread over 7 files with overlapping cases** (`tickets.test.ts` and `ticket-commands.test.ts` set up the same way), and `openTicket` is defined 3 times (`tickets`, `ticket-commands`, `quickrank-ticket`). `buttons-panels.test.ts` duplicates `button-games`; `message-tools` also covers `info` and `randomword`.
- **Wire snapshots are too big to review**: 12k and 9k lines. Render the components compactly.
- **The unit-test layout is inconsistent:**
    - The framework test harness is written 4 times.
    - `unit/harness/` holds tests _of_ the harness.

## 6. Tooling, CI and infra

- **The test harness copies the hardening flags**: `tests/harness/start-bot.ts` (edge, bot and launcher), `tests/harness/docs-dump.ts` and `tests/scenarios/registration-order.test.ts` pass `--disable-proto=delete` themselves instead of reading `nix/node-flags.json`. The launcher passes its own flags on to the bot processes, so the harness's are what they get.

## 7. Comment hygiene

- fake-discord's route labels are named after the feature that first needed each route (`tests/harness/fake-discord.ts`).

# Naming issues

## 2. Cryptic abbreviations

- **`Msg`, `md`, `cdn`, `fits`, `none`, `place`, `split`, `square`, `fire`, `label`** are exported from framework or feature modules. Short generic exports read badly at the import site.

## 3. Names that say the wrong thing

- **`lib/mentions.ts` vs `framework/mentions.ts`**: the first builds `allowed_mentions` (rename it `allowedMentions.ts`); the second decides who a stored text may ping.
- **`common.ts` (×2: `styles/`, `msgtools/`)**: grab-bag file names.
- **`Pinbottom` / `pinbottom`**: fine as a user-facing feature name, but `pinbottom/command.ts` is the only singular `command.ts`.
- **`kind: "words"` on `channelByName`**: used as a behaviour flag, not a docs kind.

## 4. The same name for different things

These exported names are defined more than once with different meanings:

| Name              | Defined | Notes                                        |
| ----------------- | ------- | -------------------------------------------- |
| `Route`           | 2×      |                                              |
| `SlashOption`     | 2×      | different shapes                             |
| `TimedEvent`      | 2×      |                                              |
| `Player`          | 2×      |                                              |
| `Style`           | 2×      |                                              |
| `Board`           | 2×      |                                              |
| `displayName`     | 2×      |                                              |
| `send`            | 2×      |                                              |
| `escapeMarkdown`  | 2×      | different rules; one shadows the framework's |
| `panelMessage`    | 3×      |                                              |
| `tileset`         | 3×      |                                              |
| `docsPages`       | 3×      |                                              |
| `removedCommands` | 2×      |                                              |
| `plural`          | 4×      | 4 different signatures                       |
| `sleep`           | 11×     |                                              |

## 5. Spelling and casing inconsistencies

- **`get…` for getters:** the framework's `GuildSettings` (`getPrefix`, `getManageBotRole`, `getFunEnabled`, `getCommandErrors`), used in most features.
- **`new…` vs `make…` vs `create…`:** `newErrorCode` next to `make…` (`makeCtx`, `makeBackgroundCtx`, and the games' `make…`) and `create…` (`createCore`, `createTicket`, `createRest`).
- **`…Commands` vs `commands`:** some features export `commands`, others `speedrunCommands` / `infoCommands` / `remindmeCommands`.

# More issues

## Checked with grep

1. **Global mutable state and setup on import.** Mostly done: the bot is built once at startup (`src/bot/app.ts`, `createBot` then `startBot`) and passed in, nothing connects or registers on import, and the `set…` injectors and the tests' `vi.mock` workarounds for them are gone. Still module-level: the log, the metrics and usage registries, the docs registry, the slash-mention ids, and the autodelete pause denials.

2. **The injected clock is bypassed.** `ctx.now()` is used 40 times, but `Date.now()` still appears in features: `panels/editor.ts:681`, which shows a raw "N ms ago" to users, and `speedrun/api.ts`. Elsewhere in `src/`, `Date.now()` is common in code that isn't feature code, so timer tests depend on wall-clock time. Games, fun commands and custom command lists draw from `ctx.random()`; only the error codes (`framework/errors.ts`) use `Math.random()`, as identifiers.

## Not checked yet, but worth a pass

3. **Function size and complexity.** The god-files were flagged, but not long functions inside otherwise reasonable files. Examples include the ~150-line `interactions.ts run()`, `installRoutes()` (~880 lines, `tests/harness/fake-discord/routes.ts`), and `editor.ts` screens. Functions with many positional or boolean parameters fall in the same category. An eslint `max-lines-per-function` / `complexity` report would list them.

4. **Type design.** The review looked at casts and `any`. It didn't look at:
    - optional (`?:`) used where `| null` is meant;
    - bags of optional fields that should be tagged unions (`HelpData.examples` is one known case);
    - `string` where a branded type such as `Snowflake`, `GuildId` or `DocsPath` would stop mix-ups;
    - `Record<string, …>` that should be a `Map`.

5. **Performance and resource hygiene.** Checked: the settings cache, collectors and in-memory timed events are bounded or expire, hot paths read cached settings, the startup reconciliation and timed-event cancels are batched, and the retention deletes use indexes. Left:
    - `games/randomword/` keeps every trophy winner's count in a map until a restart (by design, but unbounded).
    - db-stats reads every configured server's settings JSON (custom commands, autodelete rules) every 15 minutes to count features; a SQL count per feature would read less.

6. **Discord markdown to HTML twice.** The website draws Discord with the demo's `discord.css` now, but `demo/ui/markdown.ts` and `src/docs/site/html.ts`'s `discordMarkdownToHTML` still both parse Discord markdown (the website's reads DG markers and plain `@names`, the demo's Discord ids). Replacing the help pages' hand-written examples (`{ExampleUserMessage}`, `{ExampleBotMessage}`) with recorded example flows would leave one.

7. **Large data and generated files in git.** The Grafana dashboard JSON (`nix/monitoring/dashboards/`, about 4,800 lines, exported by hand from Grafana) could be generated from a short description of its panels; checking that needs the monitoring VM test. The snapshots are the wire-snapshot item in section 5. (The random word list is plain text now, `words.txt`.)

8. **Determinism and isolation in tests.** Tests that depend on run order, random inputs without seeds, and temporary directories that aren't cleaned up.

# Parallel sources of truth

Code that rebuilds, guesses or re-checks something another part of the program already
knows. Each one wants a single source that the others read, not a check that they agree.

- **The docs refer to commands and pages by strings, and a drift check catches mismatches.**
    - `src/docs/slashforms.ts` guesses a usage line's or example's slash form. It takes the longest leading words that name a command, then pairs the rest with the registered options by position. The `Command` already has its arguments in order with names. `sitegen.ts` has a second copy (`slashParts`).
    - `help/catalog.ts` lists topics by docs path and command name. A page's `panel` names a settings area by string, and `{Command|…}` names a command by text. `src/docs/drift.ts` checks after the fact that each string exists, and so do the build checks.
    - The framework fills global maps for the docs (`slashFormOfTextCommand`, `frameworkCommandDocsPaths`, `pagelessCommands`, `globalCommandHelp`, `setRegisteredSlashCommands`), because `src/docs` isn't meant to import the bot. But `drift.ts` imports `settings/home` and `help/catalog` anyway.
    - `slashDocsPath` (`dg.ts`) finds a page by scanning every command for a matching slash path.
- **Two permission vocabularies.** The framework's `RunnerPerm` (`requires.ts`) and the docs' `RunnerPermission` (`registry.ts`) name the same permissions differently. `helpData` translates one into the other (`manage_messages_here` → `manage_messages_thischannel`, and it drops `manage_messages`). `slashforms.ts` `permissionText` words the docs' names.
- **`HelpData` copies `CommandDocs`** into a second shape for the docs registry, keyed by path.
- **Command calls written by hand in messages:** `` `${prefix}emoji unrestrict ${id}` `` (`emoji/index.ts`), the `lists` texts (`custom-commands/texts.ts`), `purge`, `minesweeper`'s usage line, `styles`, and `channels sendMany has been renamed` (`channels/send.ts`). A renamed command leaves them wrong, and they always show the text form, even to someone using slash commands. They want a framework helper that formats a call to a `Command` with arguments, in the form the person uses.
- **Help paths are written per command** (`/help/customcommands/quotes/remove` for `command remove`, `/help/channels/slowmode/set`). Each feature picks its own hierarchy, and a feature's panel page sits elsewhere (`/help/autoban`, but `/help/administration/autoban` for its panel). Paths that come from the command or the feature would leave the redirects table as the only list of old URLs.
    - Proposal (B): a command's page is `/help/<feature>/<its words>` (`/help/custom-commands/command/remove`, `/help/emoji/restrict`), the feature's own command (its panel: `autodelete`, `ticket`, `quickrank`, `panel`, `autoban`, `messages`) is `/help/<feature>`, and a feature's other pages are `/help/<feature>/<topic>`. `<feature>` is the feature's name in kebab case (one place, on the `Feature`). Commands lose `docs.path`; the registry gives each its path when the feature registers it, and docs markup, `help/catalog.ts` and the examples name a command by its name or object, not by its path. Removed-command notices get no page (a command that only answers needs none). Every path that moves gets a `redirects.json` entry, written once by a script from today's registry; from then on that table is the only list of old URLs, and a test checks each target exists. About 40 of the 160 commands move (games from `/help/fun/…` to `/help/games/…`, the `customcommands/quotes` and `test`/`owner` pages, `/help/time`, `/help/sendmsg`, …). It changes the docs registry and how DG names pages, so it waits for D's docs restructuring (§3 sitegen, §4 DG renderers).
- **The fake Discord lists its REST routes by hand** (`tests/harness/fake-discord.ts`, with `MESSAGE_ROUTES` and `wire.ts`'s `WIRE_ROUTES`), beside the route table (`src/lib/discord-routes.ts`) that the edge's allowlist, the metric labels and the bot's REST client (`DiscordRest.call`) read. D, while splitting fake-discord.ts: key its handlers by the table's `RouteKey`, so a route the bot can call and the fake can't answer is a type error.
- **The unknown-interaction answer parses custom_ids itself** (`slash-command-manager.ts`: `split("|")` and a `#…#` regex). That is a third parser beside `framework/interactions.ts` and `framework/elements.ts`.
- **Setters that hand data to modules:** `setCommandIds` and `setCommandIdRefresh` (`slash-mentions.ts`), `setGatewayInfo` and `setTimedEventsDb` (metrics), `setLogShard` and `setEditInterval`. Also the exported mutable `serverStartTime` (`lib/errors.ts`). Each is a value the bot could pass in where it builds the module (More #1).
- **Removed-command notices** (`channels/removed.ts`) build fake help paths (`/help/deprecated/…`, `/help/removed/…`) and a "renamed as part of Interpunct Bot 3.0" text. A notice is a command that only answers, but it needs a docs path because every command must have one.
- **db-stats reads the servers' settings JSON itself** (`observability/db-stats.ts` `configured()`): it knows that a welcome message is `member_messages.welcome.action === "message"` and how autodelete rules store their type, beside the features' checks (`stored-json.ts` in each feature's `storage.ts`). Each feature could say what it counts as configured, and db-stats ask them.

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
- **`db-stats.ts` knows each feature's stored settings shape** to count what is set up; each
  feature could say what it counts (A, with each feature's owner).
- **A panel opened before a deploy that changes its stored state** breaks on its next
  render: stored element states have no version (tickets' are converted by the migration,
  others aren't).
- **Two "and" lists:** `lib/text.ts` `humanList` (Oxford comma) and quickrank's `andList`
  (none). Merging them changes visible text.
- **Other features' tests spell the quickrank settings by hand** (`long-timers`,
  `dispatcher`): `tests/harness/quickrank.ts` has `quickrankSettings`.
- **`ticket-logs.test.ts` makes an uploads channel** and checks nothing is posted there;
  nothing stores one any more.
- **`timed_events.search`** names the column a timed event is found by (its kind and key);
  a clearer name wants a migration.
- **Games:** the retention metric's label is `games` though it counts elements; the random
  word trophies map and `pause.ts` are module-level maps (B).
- **The demo's autodelete sample** points to removed commands (B).

# Confirmation pass

Surely once all of these are fixed there will be many more code uncleanliness issues to find. This could go on forever but eventually we will reach diminishing returns, at which point it is time to stop.

## Found in the confirmation pass (infrastructure, edge, observability, lib, games, fun, styles, website, nix)

The infrastructure side was fixed where it was small. What is left:

### Games, fun and styles (B's features; each bug wants a pinned test first)

- **Wrong behaviour:**
    - Rematches (`shared/lobby.ts` `rematch()`) and play-against-yourself copies (`button-games.ts`) post a game without `gameStarted`, so started and ended counts drift apart.
    - Random word takes the 5 trophies (`random-word/game.ts`) before `picture()` fetches the image; if that fails, they are gone and no game happens.
    - Checkers offers a "back" move (`checkers/rules.ts` `getMoves`, `tiles.interaction.back`) that `checkers/game.ts` never draws.
    - Ultimate tic tac toe's move `apply` writes to the `minitile` captured from `getMoves`' state, not the state it is given.
    - Minesweeper's usage line names defaults (`customemojis`, `10x10`, `15%`) the code doesn't use (`emojis`, 13×15), and links `/minesweeper` through a redirect.
    - `counted()` wraps four elements with no `ENDS` entry (calculator, getting over it, both battleship boards); battleship counts its end by hand with a literal name.
    - Trivia's fetch to opentdb.com has no `res.ok` check and no timeout; its answering ends from a raw `setTimeout` in a `finally` (the collector has `time`).
    - `fun/info.ts` (stats): `toLocaleString()` without the file's `"en-US"`, the `-1` "unknown" printed as "-1 total", and an empty "Shards:" line for a process without shards.
- **Duplication:**
    - The two-player flow (lobby, cancel, over and rematch, turn check, give up) is written five times (tic tac toe, circle game, infinite tic tac toe, battleship, `board-game.ts`); `"Error! Unsupported "` appears 9 times.
    - Give Up in four board games, with three different "not your turn" texts.
    - Three identical end-of-game lambdas in `games/metrics.ts`.
    - Paper soccer's rules text twice, already different (`rules.ts` render's first part is unused); connect 4's rules text twice, and `checkTie` repeats `getMoves`.
    - `range()`, the battleship arrow table, the empty-label rule and a hand-built Rematch button, each copied.
    - `const fun: Requires = { fun: true }` declared in five fun files.
    - In `styles/`, `someRole` and `aRole` are the same function (and `aRole`'s comment says "the bot's highest role" but it returns the server's), and `press` is defined twice; comments name `common.ts sampleRoute` and `errors.ts`, which are `route.ts` and `errors-panel.ts`.
- **Dead code and odd names:**
    - `shared/board.ts`: `makeRules` is the identity, `makeTileset` a wrapper, and `boardMegarender` has an unused width parameter.
    - Checkers: `[A, B] = [10, 11, 12]`, three identical `status1` branches, a `tie` status nothing sets, a wrapper `getMoves` that calls `getMoves`, and a TODO.
    - Circle game's "Tie" message (can't happen, and would print its reason twice) and tic tac toe's "Someone won but I'm not sure who".
    - Random word's text-surface usage branch (`/play` is slash only).
    - Old battleship boards: `aimed` is true when _not_ aimed, and `placeShip` repeats `rules.ts`' `place`.
    - The calculator clones its whole state to compute one boolean; its `ops` means "operator buttons disabled".
    - Getting over it stores a `start_time` it never reads.
- **Types:** battleship's `row.state as BattleshipState` and `seat as Seat` (×3); `styles/index.ts` `names()` casts through `unknown`, and `route.ts` repeats `parse`'s lookup with a `!`.
- **Names:** `play` is both `/play` (`games/play.ts`) and the fake music player (`fun/jokes.ts`): add it to the "same name" table.
