# General issues

## 0. Fix before the cleanup

- **Tests that guard against forged custom_ids,** which `CLAUDE.md`'s threat model says not to do. The fake Discord accepts a click on any custom_id (`clickButton`/`chooseInSelect`), so it should reject ids that aren't on the message, as Discord does. Then delete those tests: `quickrank-ticket:282,338`, `panels-wire:666,708,901,954`, `message-tools:511,1162`.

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

- **knip's exports check is still advisory** (`continue-on-error` in `test.yml`): about 50 exports have no importer, all outside the infrastructure code (the framework's API in `framework/index.ts` and `design.ts`, `sitegen.ts`, the games, panels, `db/guild-deletion.ts`, the demo's editor, three test-harness helpers). Make it blocking once they are gone or marked as public API.
- **The test harness copies the hardening flags**: `tests/harness/start-bot.ts` passes `--disable-proto=delete` itself instead of reading `nix/node-flags.json`.
- **Separately:** check the licence for the Whitney font served publicly from `website/public/font/`.

## 7. Comment hygiene

- fake-discord's route labels are named after the feature that first needed each route (`tests/harness/fake-discord.ts`).

# Naming issues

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

# More issues

## Checked with grep

1. **Global mutable state and setup on import.** Mostly done: the bot is built once at startup (`src/bot/app.ts`, `createBot` then `startBot`) and passed in, nothing connects or registers on import, and the `set…` injectors and the tests' `vi.mock` workarounds for them are gone. Still module-level: the log, the metrics and usage registries, the docs registry, the slash-mention ids, and the autodelete pause denials.

2. **The injected clock is bypassed.** `ctx.now()` is used 40 times, but `Date.now()` still appears in features: `panels/editor.ts:681`, which shows a raw "N ms ago" to users, and `speedrun/api.ts`. Elsewhere in `src/`, `Date.now()` is common in code that isn't feature code, so timer tests depend on wall-clock time. Games, fun commands and custom command lists draw from `ctx.random()`; only the error codes (`framework/errors.ts`, `lib/errors.ts`) use `Math.random()`, as identifiers.

## Not checked yet, but worth a pass

6. withdrawn (this was about user-facing messages, which will be done in the UX pass)

7. **Function size and complexity.** The god-files were flagged, but not long functions inside otherwise reasonable files. Examples include the ~150-line `interactions.ts run()`, `installRoutes()` (845 lines), and `editor.ts` screens. Functions with many positional or boolean parameters fall in the same category. An eslint `max-lines-per-function` / `complexity` report would list them.

8. **Import cycles and dependency direction.** Several cycles are known: tickets ↔ quickrank, and `lib` → `bot`. No tool checks this. A `madge --circular` run, or an eslint `import/no-cycle` rule plus layer rules (`lib` must not import `bot`, features must not import other features' internals), would find them all and keep them from coming back.

9. **Type design.** The review looked at casts and `any`. It didn't look at:
    - optional (`?:`) used where `| null` is meant;
    - bags of optional fields that should be tagged unions (`HelpData.examples` is one known case);
    - `string` where a branded type such as `Snowflake`, `GuildId` or `DocsPath` would stop mix-ups;
    - `Record<string, …>` that should be a `Map`.

10. **Performance and resource hygiene.** Checked: the settings cache, collectors and in-memory timed events are bounded or expire, hot paths read cached settings, the startup reconciliation and timed-event cancels are batched, and the retention deletes use indexes. Left:
    - `games/randomword/` keeps every trophy winner's count in a map until a restart (by design, but unbounded).
    - db-stats reads every configured server's settings JSON (custom commands, autodelete rules) every 15 minutes to count features; a SQL count per feature would read less.

11. **Discord markdown to HTML twice.** The website draws Discord with the demo's `discord.css` now, but `demo/ui/markdown.ts` and `sitegen.ts`'s `discordMarkdownToHTML` still both parse Discord markdown (the website's reads DG markers and plain `@names`, the demo's Discord ids). Replacing the help pages' hand-written examples (`{ExampleUserMessage}`, `{ExampleBotMessage}`) with recorded example flows would leave one.

12. **Large data and generated files in git.** The Grafana dashboard JSON (`nix/monitoring/dashboards/`, about 4,800 lines, exported by hand from Grafana) could be generated from a short description of its panels; checking that needs the monitoring VM test. The snapshots are the wire-snapshot item in section 5. (The random word list is plain text now, `words.txt`.)

13. **Website links and redirects.** `framework/design.ts` links `https://interpunct.info/editor`, which the website doesn't build. Astro's redirect pages have no `lang` or `<title>` (they redirect at once and are noindex). The website passes axe-core on every page in both themes.

14. **Determinism and isolation in tests.** Tests that depend on run order, shared state in the fake that is never reset (`external` stubs and `latency` were found), random inputs without seeds, and temporary directories that aren't cleaned up.

# Confirmation pass

Surely once all of these are fixed there will be many more code uncleanliness issues to find. This could go on forever but eventually we will reach diminishing returns, at which point it is time to stop.
