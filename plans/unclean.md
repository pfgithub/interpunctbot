# General issues

## 0. Fix before the cleanup

- **Tests that guard against forged custom_ids,** which `CLAUDE.md`'s threat model says not to do. The fake Discord accepts a click on any custom_id (`clickButton`/`chooseInSelect`), so it should reject ids that aren't on the message, as Discord does. Then delete those tests: `quickrank-ticket:282,338`, `panels-wire:666,708,901,954`, `message-tools:511,1162`.

## 1. Data layer and schema

- **Setting values are strings.** `fun_enabled` is stored as `"true"`/`"false"`, and speedrun as a `"game, category"` string. (Who sees errors and unknown commands is now `always`/`admins`/`never`.)
- **`globalKnex` is nullable**: 11 `globalKnex!` assertions (the guild row has its own `db()` accessor now), and guards that sometimes return quietly and sometimes throw. A `db()` accessor that throws once would replace them.
- **Migrations:**
    - 51 of them, 39 being 2018–22 one-column `ALTER`s. Squash them into a baseline, which also speeds up every test bot start. (The dead tables and columns are gone: `20261214000000_settings_cleanup.js`.)
    - They are JavaScript without type annotations (eslint and `tsconfig.js.json` check them, with implicit any), yet recent ones contain real logic.
    - Two share the timestamp `20261211120000`.
- **The same table list is kept by hand in four places** (`deleteAllData`, `STORED_IDS`, `stats` `TABLES`, the retention metric labels). Retention jobs are spread over four modules, with the same batch-delete loop copied in two of them.

## 2. Layout and naming

- **`src/lib/errors.ts`** is a grab-bag with cryptic names (`ilt`, `perr`).
- **`framework/testing.ts` is test-only code inside `src/`.** It also builds its own Ctx instead of using `makeCtx`.
- **Module names overlap**: two `mentions.ts`, and `games/metrics.ts` beside `observability/metrics.ts`.

## 3. God-files to split

- **`SlashCommandManager.ts`** has four jobs: the responder, answering unknown interactions, slash descriptions, and slash sync.
- **`tests/harness/fake-discord.ts`** (2873 lines): about 45 REST routes in one 845-line function, plus the gateway, HTTP server, serialisers and validation.
- **`src/docs/sitegen.ts`** (792 lines): markdown, HTML, page assembly, top.gg text and build checks.

## 4. Duplication

- **Five DG renderers**: `dgToDiscord`, `dgToMD`, `dgToPlain`, `dgToSite`, `dgToSiteRaw`. They already disagree (for example on how `Duration` renders), and 5 DG functions are used nowhere. Parse once into a tree and keep one table of renderers. The text-command-to-slash-form algorithm also exists twice (`slashforms.ts` and `sitegen.ts`).
- **Answering unknown interactions** copies the framework's error strings and checks, including a hard-coded error emoji.
- **Role-order maths twice; the permission-bit idiom about 8 times**; bot guild permissions in 3 places.
- **`tickets/invitation.ts` reimplements `arg.message`**, error strings included.
- **Hard-coded values instead of shared ones:**
    - Marker emoji ids instead of `MARKERS`.
    - Three different support-server links.
    - Hand-built `interpunct.info` URLs instead of `docsURL`.
    - The "autodelete limit" message exists three times, and the copies have drifted.
- **The same tiny helpers in many places:** `sleep` in 11 places, `plural` with 4 different signatures, markdown escaping in 3 or 4 variants, `manageBot` requires declared 8 times and written inline 21 times, `prefix + command` built 17 different ways.
- **The duration tokenizer is written twice.**
- **Raw numbers where `discord-api-types` has names**: Discord error codes, plus channel, interaction and component type numbers.

## 5. Tests

- **About 120 fixed sleeps add up to about 117 s.** The worst is 35 s in `data-deletion-reconcile:187`, and several are 5 s or more. There's already an ad-hoc barrier (send a command, wait for its reply); make it a harness `discord.barrier(channel)`. Use `timerScale` for the long timer waits.
- **Helpers repeated across files:**
    - About 25 variants of the run-a-text-command helper.
    - About 8 copies of click-a-button-and-wait.
    - Component helpers (`rowsOf`/`buttons`/`idOf`) copied around.
    - `sub`/`str` option builders in 10 files.
    - The `POST_MSG` route constant in 15 files.
    - The bot's role looked up by name in 27 places.
    - Role positions set by hand 30 times, with a workaround to tell the bot.
- **The fake Discord is weakly typed**: about 36 `any`, untyped components, and an untyped `RecordedCall.body`.
- **Ticket tests are spread over 7 files with overlapping cases**, and `openTicket` is defined 3 times. `buttons-panels.test.ts` duplicates `button-games`; `message-tools` also covers `info` and `randomword`.
- **Wire snapshots are too big to review**: 12k and 9k lines. Render the components compactly.
- **The unit-test layout is inconsistent:**
    - `tests/edge/` holds unit tests outside `tests/unit/`.
    - The framework test harness is written 4 times.
    - `unit/harness/` holds tests _of_ the harness.
    - Every unit run builds the whole bot first. Split vitest into projects so unit tests skip the build.
- **Per-test reset of the fake's settings is ad hoc**: some are reset by hand with try/finally, and others are never reset.

## 6. Tooling, CI and infra

- **knip skips the exports of the files being split** (`ignoreIssues` in `knip.json`): `sitegen.ts`, `slash-command-manager.ts`, `tests/harness/fake-discord.ts`, `lib/errors.ts` and `docs/dg.ts`. Take each out of the list once it is split, and remove what knip then reports.
- **The test harness copies the hardening flags**: `tests/harness/start-bot.ts` passes `--disable-proto=delete` itself instead of reading `nix/node-flags.json`.

## 7. Comment hygiene

- fake-discord's route labels are named after the feature that first needed each route (`tests/harness/fake-discord.ts`).

# Naming issues

## 1. Names that are history or version numbers

- **The column `time_64b`** of `timed_events`: "64b" is a storage detail. `due_at` would say what it is. (The table, the class and the log prefix are renamed.)
- **`speedrunv2`, `channeloptions2`, `index-fields-2`** in migration names. Those filenames must stay, because knex records them, but no code identifier should carry them.

## 2. Cryptic abbreviations

- **`ilt` / `perr`** (`lib/errors.ts:23,44`), with `reportILTFailure` and the local `ewid` ("error with id"). These are core error helpers used everywhere, and the names say nothing. Suggest `settle()` / `runInBackground()` / `reportBackgroundFailure()`.
- **`DG`** (`dg.ts`, `parseDG.ts`, `dgToSite`, `dgToMD`…): nothing in the code says what DG stands for. It's the docs markup, so `docsMarkup` / `parseDocsMarkup` / `markupToSite`. There are also two `dg.ts` files, and `tickets/dg.ts` isn't about docs markup at all: it holds `botPermissionsIn`.
- **`printrule`** (autodelete): it formats a rule, so `formatRule`.
- **`getURL`**: it fetches JSON without checking `res.ok`. Suggest `fetchJson`.
- **`Msg`, `md`, `cdn`, `fits`, `none`, `place`, `split`, `square`, `fire`, `label`** are exported from framework or feature modules. Short generic exports read badly at the import site.

## 3. Names that say the wrong thing

- **`SlashCommandManager`**: it is mainly the interaction responder plus the unknown-interaction fallback; slash sync is only a third of it. Split it and name the parts (see the god-file item).
- **`lib/mentions.ts` vs `framework/mentions.ts`**: the first builds `allowed_mentions` (rename it `allowedMentions.ts`); the second decides who a stored text may ping.
- **`common.ts` (×2: `styles/`, `msgtools/`)**: grab-bag file names.
- **`Pinbottom` / `pinbottom`**: fine as a user-facing feature name, but `pinbottom/command.ts` is the only singular `command.ts`.
- **`tickets/index.ts` exports `settings`** and is imported as `* as settings`, which reads like the settings feature.
- **`ArgError.page`** sometimes holds user text, not a page.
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

Near-duplicates that should be one name:

- `CollectOptions` / `CollectOpts`
- `RunnerPerm` / `RunnerPermission`
- `WithoutType` / `DistributiveOmit`
- `escapeHTML` / `escapeHtml`

## 5. Spelling and casing inconsistencies

- **`ID` vs `Id`:** most code uses `Id`, but there are `AutodeleteRuleNoID`, `nextID`, `channelID`, `ErrorWithID`, `pinnedMessageID`, `guildID`.
- **`get…` vs `…Of` vs bare nouns for getters:** `getPrefix`, `getUnknownCommandMessages`, `pinbottomOf`, `ticketConfig`, `quickrankConfig`, `listRules`.
- **`new…` vs `make…` vs `create…`:** `newErrorCode` next to `make…` (`makeCtx`, `makeBackgroundCtx`, and the games' `make…`) and `create…` (`createCore`, `createTicket`, `createRest`).
- **`…Commands` vs `commands`:** some features export `commands`, others `speedrunCommands` / `infoCommands` / `remindmeCommands`.

## 6. Database naming (needs migrations)

- **Columns on `guilds` mix every style:**
    - snake_case: `custom_commands`, `autoban`, `command_errors`, `unknown_commands`, `fun_enabled`, `autodelete_limit`
    - all lowercase: `managebotrole`, `channeloptions`
- **Other tables** use `guild_id` while the old ones use `guildID`.
- **`managebotrole`** stores `{ role }` JSON; `manage_bot_role` with a plain role id would be clearer.
- **The table `elements`** stores game and panel state, with a `kind` column of short codes (`BSG`, `PS2`, …). Decided: they stay as stored, opaque values; code names them through one table (`games/shared/kinds.ts`).
- The dead tables, the old settings formats and the `…2` and camelCase column names went in one migration (`20261214000000_settings_cleanup.js`); the names above are what's left.

## On renaming stored data (eg database fields and game element codes)

- These are obviously more dangerous to rename, and game element codes will require aliases for a while if renamed. Decide if it is worth it to actually rename these,
  or keep the old names as basically just an opaque identifier, using proper names in the codebase.
- Game element codes and custom_id prefixes: kept as opaque stored values (`games/shared/kinds.ts` names them in code). Database fields are still open.

# More issues

## Checked with grep

1. **Global mutable state and setup on import.** Mostly done: the bot is built once at startup (`src/bot/app.ts`, `createBot` then `startBot`) and passed in, nothing connects or registers on import, and the `set…` injectors and the tests' `vi.mock` workarounds for them are gone. Still module-level: the log, the metrics and usage registries, the docs registry, the slash-mention ids, and the autodelete pause denials.

2. **The injected clock is bypassed.** `ctx.now()` is used 40 times, but `Date.now()` still appears in features: `panels/editor.ts:681`, which shows a raw "N ms ago" to users, and `speedrun/api.ts`. Elsewhere in `src/`, `Date.now()` is common in code that isn't feature code, so timer tests depend on wall-clock time. Games, fun commands and custom command lists draw from `ctx.random()`; only the error codes (`framework/errors.ts`, `lib/errors.ts`) use `Math.random()`, as identifiers.

3. **Database JSON is parsed without validation.** There are 19 `JSON.parse` calls, many on database columns, followed by `as SomeType`. Each one is a place where old or malformed data becomes a wrongly typed object with no error. Small parse-and-check helpers per stored shape would catch it at the boundary.

4. withdrawn

## Not checked yet, but worth a pass

6. withdrawn (this was about user-facing messages, which will be done in the UX pass)

7. **Function size and complexity.** The god-files were flagged, but not long functions inside otherwise reasonable files. Examples include the ~150-line `interactions.ts run()`, `installRoutes()` (845 lines), and `editor.ts` screens. Functions with many positional or boolean parameters fall in the same category. An eslint `max-lines-per-function` / `complexity` report would list them.

8. **One import breaks the layer rules** (`npm run lint:imports`, `scripts/check-imports.mjs`, KNOWN): `lib/errors.ts` imports `observability/report-error.ts`. It goes when `lib/errors.ts` is split.

9. **Type design.** The review looked at casts and `any`. It didn't look at:
    - optional (`?:`) used where `| null` is meant;
    - bags of optional fields that should be tagged unions (`HelpData.examples` is one known case);
    - `string` where a branded type such as `Snowflake`, `GuildId` or `DocsPath` would stop mix-ups;
    - `Record<string, …>` that should be a `Map`.

10. **Performance and resource hygiene.** Unbounded in-memory caches and maps (the guild settings cache, `memory_events`, collectors), per-message database reads on hot paths, N+1 queries in loops, and whole-table scans in stats and retention.

11. **Discord markdown to HTML twice.** The website draws Discord with the demo's `discord.css` now, but `demo/ui/markdown.ts` and `sitegen.ts`'s `discordMarkdownToHTML` still both parse Discord markdown (the website's reads DG markers and plain `@names`, the demo's Discord ids). Replacing the help pages' hand-written examples (`{ExampleUserMessage}`, `{ExampleBotMessage}`) with recorded example flows would leave one.

12. **Large data and generated files in git.** The Grafana dashboard JSON (`nix/monitoring/dashboards/`, about 4,800 lines, exported by hand from Grafana) could be generated from a short description of its panels; checking that needs the monitoring VM test. The snapshots are the wire-snapshot item in section 5. (The random word list is plain text now, `words.txt`.)

13. **Determinism and isolation in tests.** Tests that depend on run order, shared state in the fake that is never reset (`external` stubs and `latency` were found), random inputs without seeds, and temporary directories that aren't cleaned up.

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
- **Discord's REST routes are listed by hand three times:**
    - the edge's allowlist (`edge/policy.ts`)
    - the metrics' `ROUTE_WORDS` (`observability/metrics.ts`), which decide which path segments become metric labels
    - the fake Discord's routes
      The bot's call sites are a fourth, untyped list. One route table of method and path template could feed the allowlist, the metric labels and a typed REST client. `edge/interactions.ts` `RESPONSE_TYPES` also numbers by hand what `discord-api-types` names.
- **The unknown-interaction answer parses custom_ids itself** (`slash-command-manager.ts`: `split("|")` and a `#…#` regex). That is a third parser beside `framework/interactions.ts` and `framework/elements.ts`.
- **Setters that hand data to modules:** `setCommandIds` and `setCommandIdRefresh` (`slash-mentions.ts`), `setGatewayInfo` and `setTimedEventsDb` (metrics), `setLogShard`, `setEditInterval`, and `onElementsPurged` (`jobs/retention.ts`). Also the exported mutable `serverStartTime` (`lib/errors.ts`). Each is a value the bot could pass in where it builds the module (More #1).
- **Removed-command notices** (`channels/removed.ts`) build fake help paths (`/help/deprecated/…`, `/help/removed/…`) and a "renamed as part of Interpunct Bot 3.0" text. A notice is a command that only answers, but it needs a docs path because every command must have one.

# Full pass: every file

The lists above come from searches, so they miss what no search finds. Once a session's
current items are done, it reads every file in its share (below), whatever its state, and
fixes what it finds there. Example: `observability/log.ts` parses `JOURNAL_STREAM` itself
(`js.split(":")`, `js` for a name) instead of `env.ts` giving `{ dev, ino }`. It checks the
journal with `fstat` on import, and it calls a process index `shard` (`setLogShard`, the
`shard=` field). None of that is listed above.

For each file, check:

- Its name, and every name in it, against `plans/naming.md`.
- Whether it should exist: merge it, split it or move it to where it belongs.
- Parsing, formatting or rules that another file already has, and facts known in two places
  (see "Parallel sources of truth").
- Types: `as` casts, `any`, optional fields that are really a union, strings that should be
  a union or a branded id, and stringly-typed references.
- Error handling and async: swallowed errors, unawaited promises, work done on import.
- Dead code, unused parameters, needless indirection, functions that are too long or take
  too many parameters.
- Comments against `plans/naming.md`.
- Its tests: they test what the file promises, through helpers, not by copying them.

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
    - Tic tac toe has the alias `"tick tack toâ€™"` (`tic-tac-toe/command.ts`), a mangled `’`.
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

### Infrastructure (bigger, or another session's area)

- **The NixOS VM tests run only in the monthly flake update** (`vm`, `vm-monitoring`, `deploy`): a change to `module.nix`, `deploy.nix` or `monitoring.nix` reaches production with `nix flake check --no-build` only. Run them in `test.yml` when `nix/**` changes, or in `deploy.yml` before deploying (GitHub's runners have KVM).
- **`interpunct-deploy.sh` repeats the module's defaults** as `${…:-…}` fallbacks nix always overrides, and hard-codes the heartbeat directory (`/var/lib/interpunct/heartbeat`).
- **`monitoring.nix` has five hand-written `InaccessiblePaths` lists** that have drifted (some include `/var/lib/private`, Grafana's has `/run/interpunct`, which nothing creates); the heartbeat unit repeats part of `commonHardening`.
- **Option names that don't match:** `testingUsers` (nix) is `testing.users` (config); monitoring's `edgeMetricsPort` is the bot module's `edge.metricsPort`; the edge's `MemoryMax = "1G"` is fixed while the bot's is an option.
- **Agent access's port (8091), path (`/ssh-tunnel/`) and key are written in about six places** (`scripts/agent/*.sh`, `tunnel-selftest.py`, the host config) next to `agent-access.nix`'s options.
- **`local-smoke.sh` copies the module's permission-model flags** and hard-codes `x86_64-linux`; the launcher (`src/launcher.ts`) writes `--disable-proto=delete` itself. Both next to `nix/node-flags.json`.
- **`src/config.ts` reads and parses the config file on import** (and logs), the last module that does work on import besides the registries listed in More #1.
- **`usage_daily.shard` holds a bot process index**, not a shard (C: a column name).
