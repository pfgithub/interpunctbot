# D1: delete the old router, libfancy v1, the DG parsers' old users and SlashCommandManager's bridge

Branch `claude/cleanup-D1`, from `main` at `31566ba` (main merged again at `6b4fe8a`).

## Commits

| commit    | what                                                                                                                                                                                                                                         |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `75d8ce6` | Tests: pins for the answers to an unknown modal, an unknown command in a hidden channel and an unknown autocomplete (the old dispatch's paths no test covered)                                                                               |
| `d437fe8` | Help pages and the unknown-command reply as framework text fallbacks; the dispatcher stops building an `Info`; `src/legacy.ts` deleted                                                                                                       |
| `f3ade4f` | Delete the old router, `Info.ts`, `argumentparser.ts`, libfancy v1 and SlashCommandManager's bridge; the DG renderer takes `{ slash, prefix, atme }`                                                                                         |
| `45c2579` | `messages.ts`'s last helpers → `src/lib/text.ts` (`humanList` with an empty text, `ordinal`) and the framework's escaping; `messages.ts` and `src/messages/` deleted                                                                         |
| `17b4d9a` | Quickrank gives roles with `addRole`; `setMemberRoles` and the edge's member PATCH removed (named wire change, below)                                                                                                                        |
| `8631252` | Moves only: `NewRouter.ts` → `src/docs/registry.ts`, `parseDiscordDG.ts` → `src/docs/dg.ts`, `parseDGv2.ts` → `src/docs/parseDG.ts`, `slashforms.ts` → `src/docs/`, `src/fancy/lib/*` → `src/lib/`, `channelsDocs.ts` → the channels feature |
| `5988474` | `/help/channels` is the channels feature's `docsPages` entry; `src/commands/` (with the unreferenced `scp.md`) deleted                                                                                                                       |
| `47eea01` | Dead code only the old code used: four `Database` accessors, `isUsageResult`, `getMembers`, commented-out code in `index.ts`; `InteractionHelper` unexported                                                                                 |
| `7566cfd` | Comments that pointed at deleted files now describe the code; README / CLAUDE.md layout; `plans/framework.md` facade notes                                                                                                                   |
| `4262b38` | Website link check: stop reading the deleted `messages.ts` (see "Checks": it broke `website:build`'s link step from `45c2579` until here)                                                                                                    |

## What was deleted (lines)

| file                                                                              | before | after                                 |
| --------------------------------------------------------------------------------- | -----: | ------------------------------------- |
| `src/commands/argumentparser.ts`                                                  |    765 | deleted                               |
| `src/Info.ts` (with the role helpers `memberCanManageRole`, `perm*CanManageRole`) |    667 | deleted                               |
| `src/fancy/fancylib.ts`, `fancyhmr.ts`, `fancyuser.ts`, `README.md`               |  1,252 | deleted                               |
| `src/legacy.ts`                                                                   |     67 | deleted                               |
| `messages.ts`, `src/messages/{arguments,emoji,failure,fun}.ts`                    |    393 | deleted                               |
| `src/commands/channelmanagement.ts`, `src/commands/fun/scp.md`                    |      7 | deleted                               |
| `src/NewRouter.ts` → `src/docs/registry.ts`                                       |    444 | 213 (the docs registry only)          |
| `src/SlashCommandManager.ts`                                                      |  1,338 | 664                                   |
| `src/parseDiscordDG.ts` → `src/docs/dg.ts`                                        |    493 | 481                                   |
| `src/dispatcher.ts`                                                               |    242 | 179                                   |
| `src/events/unknownCommand.ts`                                                    |     58 | 78 (now two framework text fallbacks) |

Over `src/`, `index.ts`, `bot.ts` and `messages.ts`: 609 lines added, 4,816 removed (`git diff --shortstat 31566ba HEAD`, which includes main's merged commits; those touched no code).

knip's advisory unused-exports count (`npx knip`): 79 unused exports and 88 unused exported types before, 42 and 56 after.

## What moved where

- **Docs registry** (`globalDocs`, `globalCommandHelp`, `addHelpDocsPage`/`addErrorDocsPage`/`addDocsWebPage`, `commandDocsPath`, `docsURL`, the registration close and `--gen-docs` on the first tick): what was left of `NewRouter.ts`, now `src/docs/registry.ts`. The framework's runtime fills it, help, argument errors and the website read it.
- **DG renderer**: `src/docs/dg.ts` (and `parseDG.ts`, `slashforms.ts` beside it). It takes `DiscordOpts { slash, prefix, atme }`, the three things it read from an `Info`. `{Perm|…}` names are checked by `permissionText`, which knows the same names as the old router's permission lists.
- **Help pages by their words and "Command `x` not found"**: two `TextFallback`s in `src/events/unknownCommand.ts`, which the dispatcher passes to `framework.runTextFallback(…, after)` behind the features' own (custom commands). The unknown-command reply ignores `commandErrors` as `Info.errorAlways` did: a new reply tone, `"error"` (`response.ts`).
- **Interactions no framework handler takes** (old buttons, modals, unknown commands): `answerUnknown` in `SlashCommandManager.ts`, same texts and usage names as the old dispatch, without discord.js structures or an `Info`. SlashCommandManager.ts keeps the `InteractionHelper` (the framework's `Responder`), the registration payloads (the framework's slash commands and message menu) and the sync with Discord.
- **Timed events, error reports, the event runner**: `src/fancy/lib/*` → `src/lib/` (same file names). `src/fancy/` and `src/commands/` are gone.
- **`/help/channels`**: a `docsPages` entry of the channels feature (`src/bot/features/channels/docs.ts`).
- **`messages.ts` helpers**: `andlist` → `humanList(items, "and", "*Empty list oops*")`, `messages.nd` → `ordinal` (both `src/lib/text.ts`), `safe` → the framework's `escapeLikeOldRouter`, the two emoji strings inline.

## Output differences

No answer text, ping or reaction changed: no expected output in the suite changed, the website's `dist/` is byte-identical to `main`'s, and the registration dump (slash payloads in sync order, slash forms, element kinds, routes) is identical. Named differences:

- **Quickrank wire change** (decision for the reviews G6/G3 follow-up): giving a rank was one `PATCH /guilds/:guild/members/:user {"roles": [...]}` (a read-modify-write that could lose a concurrent role change) and is now one `PUT /guilds/:guild/members/:user/roles/:role` per role, in the rank's order (its role, then what it provides), with the same audit-log reason. If one PUT fails, the roles before it stay given; the user gets the same internal error. The edge's REST policy no longer allows the member PATCH (nothing else used it). The quickrank tests now check the PUTs.
- **Usage counters, error path only**: a help page that fails to render is counted under `docs_page` (was `unknown`) and is now also an error report. The user sees the same internal-error text.
- **Test changes that aren't answers**: the registration dump drops the old router's command, interaction-handler, modal-handler and sub-command-warning lists (all four were empty; the registries are gone); the misc "every docs page linked from an error exists" scan expects more than 5 paths (was 10; `Info.ts`'s four role-helper paths are gone with it); `registry.test.ts` drops the `textNameClashes` test (the function is gone).
- **KNOWN BUG pinned** (`tests/unit/lib-text.test.ts`): `ordinal` gives 111st, 112nd, 113rd (as `messages.nd` did). Only `speedrun` uses it ("No run found in 111st place").

## D1 follow-ups from `plans/cleanup.md`

- `commandPath` skips commands with `docs: { page: … }`: **no change needed**. `command()` refuses `page: false` unless the command is `text: false` (unit-tested in `registry.test.ts`), so every text name has a help page and `commandPath` covers every text name, aliases included. `framework.textCommand(name)` would add nothing; noted in `plans/framework.md`.
- `Info.tag`'s `$1`: gone with `Info.ts` (its last user was SlashCommandManager's unreachable "Subcommand not found").
- Old-router slash replies printing a racy `info.prefix`: gone with the old router.
- `andlist`/`orlist` → `humanList`: done (`orlist` had no users).
- Quickrank `setMemberRoles` vs `addRole`: decided for `addRole`, above.
- `fun/scp.md`: deleted. `src/messages/emoji.ts` and `fun.ts`: deleted. `Database.addError`: already gone (G9). `RequestManager.ts`: already gone.

Not done, with the reason:

- **Dropping the `games` table** (`plans/framework.md` says D1): needs a migration that destroys data and can't be rolled back with a previous build. Nothing writes `games` any more, but retention (`src/retention.ts`), stats (`src/stats.ts`) and the data-size metrics (`src/metrics.ts`) still read it; the drop and those readers are their own small task once the owner agrees.
- **SQLite `TimedEventsAt2.for_guild` as text** (B2.2, "G5 or D1"): a migration of stored rows; out of this deletion task.
- **`framework/runtime.ts` builds the Framework at import time** (B3/B4 note): still so. It no longer bites: the old files that imported the runtime and made the startup cycle are gone.
- **`Database.ts`'s `counting`/`autoreact` rule types** (G1): left. Stored rules may have them (no command creates them, but `rules.ts` and printrule handle them), so the types describe real rows. D3 can decide.

## Follow-ups for D2 (drop discord.js's `Client`)

What still uses discord.js after D1:

- `SlashCommandManager.ts`: every REST call of `InteractionHelper` and the sync goes through `client.rest`, and the application id is `client.user!.id`; `RawFile` is discord.js's type. `core.rest` and the ready payload's application id would do.
- `index.ts`: `client.on("ready")` starts the slash sync, retention and deletion sweeps; `client.on("warn"/"disconnect")`; `guildDeletionDeps.inCache` reads `client.guilds.cache`, `isBotInGuild` uses `client.rest`; `Routes` from discord.js.
- `src/lib/event_eval.ts` (`delete_message` events: `client.rest.delete`), `src/events/{activity,errorChannel,autoban}.ts`, `src/ShardHelper.ts`, `src/stats.ts`, `src/bot/features/fun/eval.ts`, `src/config.ts` (`Snowflake` type), and `src/transport/{core,cache,edge-client}.ts` (the feed into the client).
- The legacy "caught up" wait went with `src/legacy.ts`; the B3 review note about it is moot.

## Follow-ups for D3 (strict lint)

- `src/SlashCommandManager.ts`: snake_case names (`on_interaction`, `raw_interaction`, `original_filled`), `enterSafeMode` (a JSON round-trip that retries the same body after "Invalid Form Body"; either make it strip something or drop the retry), `client.user!`.
- `src/docs/dg.ts`: `commands.X.discord!` non-null assertions, `assert` for argument counts, the `Args` `safe` field set to `"never"` by two callers; `src/docs/registry.ts` keeps its own `HelpData` next to `framework/docs.ts`'s (the `examples` types differ slightly).
- The knip advisory list (42 exports, 56 types) is mostly the framework's index re-exports, sitegen helpers and edge constants: a candidate for turning on knip's `exports` check folder by folder.

## Checks

- Every commit: `npm test` on SQLite (full suite, a clean `built/` after file deletions), `npm run lint`, `npm run knip`, `npm run format:check`. `d437fe8`'s full run had one failure that came from the next commit's working-tree edits (the misc test reads `src/` at run time); the misc file passed on the committed tree in a separate worktree.
- At the head (`4262b38`): SQLite 115 files, 1,121 passed, 1 skipped; Postgres 16 (`TEST_PG_URL`, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`, as CI) 115 files, 1,123 passed; `npm run website:build` builds and the link check passes (250 pages); `website/dist` is byte-identical to the build of `main` at `31566ba`; the generated pages and the registration dump compared after `45c2579`, `8631252` and `5988474`: identical.
- `npm run website:build`'s link check failed from `45c2579` to `7566cfd` (it read the deleted `messages.ts`); fixed in `4262b38`. CI's docs job on those commits would fail; the branch head passes.
- `nix build .#default` at `4262b38`: builds (the package's fileset no longer lists `messages.ts`).
