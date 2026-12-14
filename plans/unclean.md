# General issues

## 0. Fix before the cleanup

- **`scripts/agent/deploy-test-vm.sh:13` targets production by default.** With no arguments it uses `bot.interpunct.pfg.pw`. It copies the working tree there, uncommitted changes included, and runs `nixos-rebuild switch`. That works because production has `agentAccess` on (`nix/hosts/interpunct/configuration.nix:66`). Make the host a required argument, refuse the production host, or turn `agentAccess` off in production.
- **Debug "test" commands are open to everyone in production.** `success`, `error`, `warn` and `crash` (`debug/commands.ts:39-97`) have no `requires`, so anyone can trigger an error report with `crash`. ← The correct fix here is to require 'fun' to be enabled for them, not to remove access to them. Allowing a user to trigger an error report with `ip!crash` is fine.
- **The edge allowlist permits routes no code calls** (`edge/policy.ts`): all six pins routes, permission-overwrite PUT/DELETE, the guild-scoped command routes, `/users/@me`, and others. Narrowing it is a security win.
- **The `docs` job in `test.yml` checks out the wrong commit when Deploy calls it.** Its `actions/checkout` has no `ref:`, unlike the other three jobs, so it builds the workflow's ref instead of the commit being deployed.
- **Behaviour that is wrong today.** Each of these should first be pinned as a `KNOWN BUG:` test:
    - `ip!log reset` replies "Logs have been reset." and does nothing (`logging/index.ts:57`).
    - The removed-command notice for `listRoles` shows "3.0" as its reason (`channels/removed.ts:68`).
    - `topicOwner` returns the string `"ERNOID"` when a ticket has no owner. `owner.ts` checks for it but `tickets/hooks.ts:87` doesn't, so a transcript can name `<@ERNOID>`.
    - The error-channel message prints ``ERROR CODE: `undefined` ``. A test pins it without marking it a known bug (`error-channel.test.ts:50`).
    - The minesweeper usage error gives the wrong defaults (`minesweeper.ts:275`).
    - Usage errors in the "cross" style repeat their message: `error in argument [x]: x` (`interactions.ts:471`).
    - Slash sync never pushes changes to localizations, `integration_types` or `contexts` (`SlashCommandManager.ts:573`).
    - The `down` of migration `20221028175320_timed_events_diagnostics.js` drops a column `"ticket"` instead of the six columns it added.
- **Buttons that answer users with "TODO":**
    - Panel editor: "TODO more", two Preview buttons and two "▸ More" buttons (`panels/editor.ts:548,699,702,1030,1141`).
    - `err("TODO support …")` in `games/calculator.ts:149` and `gamelibgames.ts:124`.
- **Tests that guard against forged custom_ids,** which `CLAUDE.md`'s threat model says not to do. The fake Discord accepts a click on any custom_id (`clickButton`/`chooseInSelect`), so it should reject ids that aren't on the message, as Discord does. Then delete those tests: `quickrank-ticket:282,338`, `panels-wire:666,708,901,954`, `message-tools:511,1162`.

## 1. Data layer and schema

- **Six dead tables** are still deleted, purged or measured in code: `timed_events`, `messages_per`, `errors`, `channels`, `channeloptions`, `games`. They appear in `Database.ts:362`, `guildDeletion.ts:286`, `stats.ts:36` and `retention.ts`. Drop them in one migration and delete the code.
- **About 13 dead `guilds` columns**: `rankmojis`, `rankmojiChannel`, `channel_spacing`, `speedrunv2`, `quickrank_limit`, `pmonfailure`, and others. Some are still declared in `Database.ts`.
- **Old settings formats are converted on every read** (about 120 lines in `Database.ts` and `stats.ts`):
    - `welcome`/`goodbye` are turned into `events`.
    - `quotes` is merged into `searchablePastebins`.
    - `nameScreening` falls back to `nameScreening2`.

    A one-time data migration would remove all of it. Rename `searchablePastebins` → `custom_commands` and `nameScreening2` → `autoban` at the same time.

- **Setting values are inconsistent strings.** `"false"` means "never" in `unknownCommandMessages` but "admins" in `failedPrecheckMessages`. Booleans are stored as `"true"`/`"false"`, and speedrun is a `"game, category"` string.
- **`Database.ts` is a god-class**, and most features' `storage.ts` only forward to it. Some features bypass storage anyway: `logging` and `autodelete/handler` use `Database` directly, `panels/storage` uses `globalKnex` directly, and `debug/storage` reads other features' columns. Shrink `Database` to a generic row cache and move each column's types and logic into the owning feature's `storage.ts`.
- **`globalKnex` is nullable**: 16 `globalKnex!` assertions, and guards that sometimes return quietly and sometimes throw. A `db()` accessor that throws once would replace them.
- **Migrations:**
    - 50 of them, 39 being 2018–22 one-column `ALTER`s. Squash them into a baseline, which also speeds up every test bot start.
    - They are untyped JS and never linted, yet recent ones contain real logic.
    - Two share the timestamp `20261211120000`.
- **The same table list is kept by hand in four places** (`deleteAllData`, `STORED_IDS`, `stats` `TABLES`, the retention metric labels). Retention jobs are spread over four modules, with the same batch-delete loop copied in two of them.
- **The `…2` names leak into code**: `TimedEventsAt2`/`timed_events_at2` (15 files, log prefix `TEat2`) and `nameScreening2`.

## 2. Layout and naming

- **`src/` root is a junk drawer**, mixing the database layer, observability, jobs, IPC and config. Proposed directories: `src/db/`, `src/observability/`, `src/jobs/`.
- **`src/lib/` isn't a library.** It holds services that use the database and the bot connection (`TimedEventsAt2`, `event_eval`, `report_error`), and the grab-bag `errors.ts` has cryptic names (`ilt`, `perr`).
- **Bot-process files sit outside `src/bot/`**: `src/bot/dispatcher.ts`, `src/bot/slash-command-manager.ts`, and `src/events/*` (which is really feature code).
- **Layering inversion:** `Database.ts` → `events/errorChannel` → `bot/connection`. So importing the database layer opens a gateway connection on import, and tests have to `vi.mock` around it. Report errors through `reportError` instead.
- **Four file-naming styles**: PascalCase, camelCase, snake_case and kebab-case. Tests are all kebab-case; pick one and rename in move-only commits. The feature directory `customCommands` is the only camelCase one.
- **`games/`**:
    - `battleship.ts` sits next to a `battleship/` directory.
    - `gamelib/` sits next to `gamelibgames.ts` and `lib.ts`.
    - `commands.ts` holds every game's docs text and start function (442 lines).

    Use one directory per game.

- **Test-only and demo-only features ship in the bot**, switched on by env vars in `features/index.ts`: `fwtest` (about 480 lines) and `uxsamples` (about 580 lines, partly a copy of `channels/purge`). `fun/styles/` (about 1,250 lines) is an owner-only sample gallery. Let the harness and the demo inject extra features, and move these out of `src/bot/features`.
- **`framework/testing.ts` is test-only code inside `src/`.** It also builds its own Ctx instead of using `makeCtx`.
- **Module names overlap**: six metrics/stats modules (`metrics.ts`, `stats.ts`, `processStats.ts`, `usage.ts`, `edge/metrics.ts`, `games/metrics.ts`), plus two `mentions.ts`.

## 3. God-files to split

- **`SlashCommandManager.ts`** has four jobs: the responder, answering unknown interactions, slash descriptions, and slash sync.
- **`panels/editor.ts`** (1146 lines): eight screens and a private mini-framework.
- **`tests/harness/fake-discord.ts`** (2873 lines): about 45 REST routes in one 845-line function, plus the gateway, HTTP server, serialisers and validation.
- **`src/observability/metrics.ts`** (726 lines): Prometheus primitives plus every domain's metrics. Its header list of hook functions is already stale.
- **`src/docs/sitegen.ts`** (792 lines): markdown, HTML, page assembly, top.gg text and build checks.
- **`framework/runtime.ts`** fills the docs registry as a side effect of importing it.
- **`bot/connection.ts`** is one import-time side-effect blob, and it imports a feature.

## 4. Duplication

- **`ctx.guild!`** appears about 45 times, and 7 files define their own `guildOf`/`guildId`. Narrow the type to a `GuildCtx` when `requires.guild` is set.
- **Five DG renderers**: `dgToDiscord`, `dgToMD`, `dgToPlain`, `dgToSite`, `dgToSiteRaw`. They already disagree (for example on how `Duration` renders), and 5 DG functions are used nowhere. Parse once into a tree and keep one table of renderers. The text-command-to-slash-form algorithm also exists twice (`slashforms.ts` and `sitegen.ts`).
- **Games:**
    - The join/cancel lobby is written 5 times, with 4 different state-field names.
    - The N-in-a-row check is written 4 times.
    - The old `battleship.ts` copies `battleship/rules.ts`.
    - How a game ended is found by regex-matching its display text ("gave up").
- **Answering unknown interactions** copies the framework's error strings and checks, including a hard-coded error emoji.
- **The edge↔bot protocol is defined on both sides**: message types, the intents list, refusal classes and socket names.
- **Two Prometheus text-format implementations**, in the edge and in the bot.
- **Role-order maths twice; the permission-bit idiom about 8 times**; bot guild permissions in 3 places.
- **Mention vetting** is done 3 different ways, and `{Mention}`/`{Name}` filling 3 ways.
- **`tickets/invitation.ts` reimplements `arg.message`**, error strings included.
- **Hard-coded values instead of shared ones:**
    - Marker emoji ids instead of `MARKERS`.
    - Three different support-server links.
    - Hand-built `interpunct.info` URLs instead of `docsURL`.
    - The "autodelete limit" message exists three times, and the copies have drifted.
- **The same tiny helpers in many places:** `sleep` in 11 places, `plural` with 4 different signatures, markdown escaping in 3 or 4 variants, `manageBot` requires declared 8 times and written inline 21 times, `prefix + command` built 17 different ways.
- **Two modal systems** (`fields` and `items`). Only four features still use `fields`.
- **Five select builders**, each with an `as unknown as` cast.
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

- **knip:**
    - The exports check is advisory (`continue-on-error`).
    - `tests/**/*.ts` are all entry points, so unused helpers in the harness can never be reported.
    - About 10 value exports have no importer, for example `deleteSearch`, `shardOfGuild`, `purgeOldErrorReports`, and five in `sitegen.ts`.
- **Never linted or type-checked:** `migrations/`, `eslint-rules/`, `scripts/*.mjs`, `website/scripts/check-links.mjs`, and the website's TypeScript (no `astro check`). The eslint ignores for these paths do nothing.
- **The eslint `any` override for `demo/**` covers six rules** to excuse two `any`s.
- **The tsconfigs disagree on `useDefineForClassFields`**: `false` in the root, `true` in the tests. So unit tests run class fields differently from the built bot.
- **Node hardening flags are copied by hand in 4 places**, and the copies have drifted: `local-smoke.sh` and `dev.sh` are missing flags. `nix/package.nix` also builds unused `interpunct-shard`/`interpunct-migrate` wrappers that run without `--disable-proto=delete`.
- **Checks no CI job runs**: `checks.monitoring-rules` (needs no KVM), `vm-monitoring`, and `website`. `nix/website.nix` is a dead third copy of the website build.
- **npm scripts against the `CLAUDE.md` rule:** the root `dev` script and the website's `astro dev`. `docs:gen` runs `tsc` again right after a build.
- **Stale or one-off files:**
    - `scripts/guildstate-memory.mjs`.
    - 15 unreferenced favicon-generator files in `website/public`, and a manifest named "App".
    - An empty `website/src/content/pages`.
    - `assets/emojis/emoji.png` and the old `Reaction*.png`.
    - The `assets/README.md` path is out of date.
    - A disabled `autoUpgrade` block in the host config.
    - `website/public/syntax.js` hides a second redirect table.
- **`demo/README.md:129-201` is a to-do list** that belongs in `plans/`.
- **Separately:** check the licence for the Whitney font served publicly from `website/public/font/`.

## 7. Comment hygiene

Comments that narrate history or point at plan phases, against the `CLAUDE.md` rule. Examples: "until Phase 5" (`docs.ts`, `context.ts`, `feature.ts`, `channels/docs.ts`), "removed during the cleanup", "no longer written", "old Netlify", the history comment in `tests/tsconfig.json`, and fake-discord's route labels named after the feature that first needed each route. There are also user-facing typos that tests may pin: "permisison", "occured", "milisecond", "depricated".

# Naming issues

## 1. Names that are history or version numbers

- **`TimedEventsAt2`**, the table `timed_events_at2`, the column `time_64b` and the log prefix `[TEat2]`. "At2" was the second design and "64b" a storage detail. Rename to `timedEvents` / `timed_events` / `due_at`. The table and column need a rename migration.
- **`nameScreening2`** (code and column) next to the old `nameScreening`. It's really `autoban`.
- **`searchablePastebins`**: this is custom commands. The column, the getters and the `CustomCommandsField` type should all say so.
- **`help2`** (`games/debug.ts:123`): a debug menu of inert buttons.
- **`expiredFancylib`**, the `fancylib|…` prefix, and `legacy.ts` / `legacyGame`. They name libraries that no longer exist. Use something like `oldIds.ts` with `expiredRps` / `oldGameIds`.
- **`gamelibgames.ts`** (the games built on gamelib) next to `gamelib/` and `lib.ts`.
- **`speedrunv2`, `channeloptions2`, `index-fields-2`** in migration names. Those filenames must stay, because knex records them, but no code identifier should carry them.

## 2. Cryptic abbreviations

- **`ilt` / `perr`** (`lib/errors.ts:23,44`), with `reportILTFailure` and the local `ewid` ("error with id"). These are core error helpers used everywhere, and the names say nothing. Suggest `settle()` / `runInBackground()` / `reportBackgroundFailure()`.
- **`ourk()`** (`TimedEventsAt2.ts:43`): the query builder for the timed-events table. Call it `eventsTable()`.
- **snake_case locals** in that file: `memory_events`, `noted_during_tick`, `scheduler_enabled`, `from_now_ms`, `insert_data`.
- **`DG`** (`dg.ts`, `parseDG.ts`, `dgToSite`, `dgToMD`…): nothing in the code says what DG stands for. It's the docs markup, so `docsMarkup` / `parseDocsMarkup` / `markupToSite`. There are also two `dg.ts` files, and `tickets/dg.ts` isn't about docs markup at all: it holds `guildOf` and `botPermissionsIn`.
- **`event_eval.ts` / `callEventInternal`**: this runs a due timed event. Suggest `timedEvents/run.ts` / `runDueEvent`.
- **`printrule`** (autodelete): it formats a rule, so `formatRule`.
- **`getURL`**: it fetches JSON without checking `res.ok`. Suggest `fetchJson`.
- **Game element kind codes**: `"BSG"`, `"BSB"`, `"BTTL"`, `"PS2"`, `"CG"`, `"CHK"`, `"C4"`, `"UTTT"`, `"ITTT"`, `"GOI"`, `"CALC"`, `"PANL"`, `"STYLESERRORS"`, `"FWFLIP"`…
    - Battleship alone has three codes (BSG, BSB and BTTL), and "PS2" is paper soccer, version 2.
    - These are stored in `elements.kind` and appear in custom_ids, so renaming needs a data migration plus an alias for buttons already posted.
    - The metrics already map them to readable names (`GAME_NAMES`), so use those names as the kinds.
- **`ittt.ts`, `goi.ts`, `GOIState`, `CalcState`, `RPSState`, `ITTTState`**: these are file and type names, so spell them out (`infiniteTicTacToe.ts`, …).
- **`Msg`, `md`, `cdn`, `fits`, `none`, `place`, `split`, `square`, `fire`, `label`** are exported from framework or feature modules. Short generic exports read badly at the import site.

## 3. Names that say the wrong thing

- **`SlashCommandManager`**: it is mainly the interaction responder plus the unknown-interaction fallback; slash sync is only a third of it. Split it and name the parts (see the god-file item).
- **`Database` (class) and `Database.ts` vs `db.ts`**:
    - The class is one guild's settings row, and the framework's own type for it is already `GuildSettings`. Rename the class `GuildSettings`, and `db.ts` to `db/knex.ts`.
    - `new Database(guildId)` reads as "open a database connection".
- **`processStats.ts` / `ProcessStats`**: this is launcher IPC for `ip!stats`, unrelated to `stats.ts`.
- **`stats.ts` vs `usage.ts` vs `metrics.ts`**: these are database-size gauges, command usage counts and Prometheus output. Something like `dbStats` / `commandUsage` / `prometheus` would say which is which.
- **`errorChannel.ts` / `logError`** beside `report_error.ts` / `reportError`: two error paths with near-identical names.
- **`lib/mentions.ts` vs `framework/mentions.ts`**: the first builds `allowed_mentions` (rename it `allowedMentions.ts`); the second decides who a stored text may ping.
- **`topicOwner` returns `"ERNOID"`**: both the function name and the sentinel are misleading. Return `string | undefined`.
- **`slashCommandServer`** (config key): a string used as a boolean. Rename it `syncSlashCommands: boolean`.
- **`testSafeMode`, `booButton`, `spooky`, `noneButton`** (`games/debug.ts`): debug routes inside the games feature with joke names. Move them, and name them for what they do.
- **`fwtest`, `uxsamples`, `fun/styles`**: these are fixtures and sample galleries, but they sit next to real features.
- **`simple.ts`, `common.ts` (×2), `lib.ts`, `names.ts`, `misc`**: grab-bag file names. `fun/names.ts` holds one function used by `award`.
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

- **The same game under different spellings:**
    - `connect4` vs `connectFour`
    - `ultimatetictactoe` vs `ultimateTicTacToe`
    - `papersoccer` vs `paperSoccer`
    - `circlegame.ts` vs `circleGame`
    - `checkersGame` / `battleshipGame` / `battleshipBoard` vs `ttt` / `rps`
- **`ID` vs `Id`:** most code uses `Id`, but there are `AutodeleteRuleNoID`, `nextID`, `channelID`, `ErrorWithID`, `pinnedMessageID`, `guildID`.
- **`get…` vs `…Of` vs bare nouns for getters:** `getPrefix`, `getUnknownCommandMessages`, `pinbottomOf`, `ticketConfig`, `quickrankConfig`, `listRules`.
- **`new…` constructors** (`newTicTacToe`, `newGoi`, `newEditor` …) next to `make…` (`makeCtx`, `makeBackgroundCtx`) and `create…` (`createCore`, `createTicket`, `createRest`).
- **`…Commands` vs `commands`:** some features export `commands`, others `speedrunCommands` / `infoCommands` / `remindmeCommands`.
- **File names** use four styles: PascalCase, camelCase, snake_case and kebab-case. The tests are all kebab-case. The directory `customCommands` is the only camelCase one.

## 6. Database naming (needs migrations)

- **Columns on `guilds` mix every style:**
    - camelCase: `funEnabled`, `failedPrecheckMessages`, `unknownCommandMessages`, `nameScreening2`, `searchablePastebins`, `pinnedMessageID`
    - snake_case: `autodelete_limit`
    - all lowercase: `managebotrole`, `channeloptions`, `rankingchannels`
- **Other tables** use `guild_id` while the old ones use `guildID`.
- **`managebotrole`** stores `{ role }` JSON; `manage_bot_role` with a plain role id would be clearer.
- **The table `elements`** stores game and panel state, with a `kind` column whose codes are listed in group 2.
- **Do these renames in the same migration as the dead-table and old-settings cleanup** from the first list, so the schema churns once.

## On renaming stored data (eg database fields and game element codes)

- These are obviously more dangerous to rename, and game element codes will require aliases for a while if renamed. Decide if it is worth it to actually rename these,
  or keep the old names as basically just an opaque identifier, using proper names in the codebase.

# More issues

## Checked with grep

1. **Global mutable state and setup on import.** There are 36 module-level `let`s and 37 module-level `Map`/`Set`s in `src/`, mostly in `usage.ts`, `metrics.ts`, `TimedEventsAt2.ts`, `retention.ts`, `processStats.ts` and `slashMentions.ts`. On top of that come the `set…` injectors (`setGatewayInfo`, `setTimedEventsDb`, `setRegisteredSlashCommands`, `setFeatureEventRunner`, `setCommandIdRefresh`…) and modules that connect or register things when imported (`connection.ts`, `runtime.ts`). The consequences:
    - Load order matters.
    - Tests have to `vi.mock` around it.
    - Two bot instances can't run in one process.

    The fix is to build one app object at startup and pass it in.

2. **Environment variables are read everywhere.** There are 53 `process.env` reads in 17 files, for about 30 variables. `config.ts` exists but only owns the JSON file, so env handling is split across `db.ts`, `metrics.ts`, `usage.ts`, `stats.ts`, `log.ts`, `paths.ts`, `edge-client.ts`, `collectors.ts` and others. `NODE_ENV` is read in 5 places, beside an exported `production` constant. No single place lists every variable, its type and its default.

3. **The injected clock is bypassed.** `ctx.now()` is used 40 times, but `Date.now()` still appears in features: `panels/editor.ts:681`, which shows a raw "N ms ago" to users, and `speedrun/api.ts`. Elsewhere in `src/`, `Date.now()` is common in code that isn't feature code, so timer tests depend on wall-clock time. There are also 11 `Math.random()` calls with no injectable random source, so randomness in games and fun commands can only be tested by mocking `Math`.

4. **Database JSON is parsed without validation.** There are 19 `JSON.parse` calls, many on database columns, followed by `as SomeType`. Each one is a place where old or malformed data becomes a wrongly typed object with no error. Small parse-and-check helpers per stored shape would catch it at the boundary.

5. withdrawn

## Not checked yet, but worth a pass

6. withdrawn (this was about user-facing messages, which will be done in the UX pass)

7. **Async hygiene.** Promises started without being awaited (`void`, `perr`), whether errors in event handlers are always reported, background loops with no cancellation, timers that aren't `unref()`'d (one is known), and whether shutdown drains everything. Signal handling is implemented separately in `bot/main.ts`, `edge/main.ts` and `launcher.ts`.

8. **Function size and complexity.** The god-files were flagged, but not long functions inside otherwise reasonable files. Examples include the ~150-line `interactions.ts run()`, `installRoutes()` (845 lines), and `editor.ts` screens. Functions with many positional or boolean parameters fall in the same category. An eslint `max-lines-per-function` / `complexity` report would list them.

9. **Import cycles and dependency direction.** Several cycles are known: tickets ↔ quickrank, `Database` → `errorChannel` → `connection`, and `lib` → `bot`. No tool checks this. A `madge --circular` run, or an eslint `import/no-cycle` rule plus layer rules (`lib` must not import `bot`, features must not import other features' internals), would find them all and keep them from coming back.

10. **Type design.** The review looked at casts and `any`. It didn't look at:
    - optional (`?:`) used where `| null` is meant;
    - bags of optional fields that should be tagged unions (`HelpData.examples` is one known case);
    - `string` where a branded type such as `Snowflake`, `GuildId` or `DocsPath` would stop mix-ups;
    - `Record<string, …>` that should be a `Map`.

11. **Performance and resource hygiene.** Unbounded in-memory caches and maps (the guild settings cache, `memory_events`, collectors), per-message database reads on hot paths, N+1 queries in loops, and whole-table scans in stats and retention.

12. **Duplicated CSS and front-end code.** `demo/ui/style.css` (1178 lines) and `website/src/styles/site.css` (827 lines) probably both reimplement Discord's look. `demo/ui/markdown.ts` and `sitegen.ts` both render Discord markdown to HTML.

13. **Large data and generated files in git.** `words.json` (5.9 MB), 20k+ lines of snapshots, and the Grafana dashboard JSON (about 4,800 lines). Are any of them better generated, compressed, or stored as plain text?

14. **Accessibility and HTML hygiene** on the website and the demo page. (this is not important for the demo page, as that is an internal tool. it is important for the website.)

15. **Repository hygiene.** Whether `.git-blame-ignore-revs` stays up to date for formatting commits, a commit-message convention, and what `.gitignore` and `.prettierignore` cover.

16. **Determinism and isolation in tests.** Tests that depend on run order, shared state in the fake that is never reset (`external` stubs and `latency` were found), random inputs without seeds, and temporary directories that aren't cleaned up.

# Confirmation pass

Surely once all of these are fixed there will be many more code uncleanliness issues to find. This could go on forever but eventually we will reach diminishing returns, at which point it is time to stop.
