# G11: meta and small features on the framework

_Branch `claude/cleanup-G11`. `plans/framework.md` §3.3, row G11: help, about/invite, the test and owner commands, /diagnose, emoji, the logging notices and speedrun move to `src/bot/features/`, slash and text forms together. Known bugs 10 and 18 fixed; 19 resolved by the docs text._

## What moved

| feature             | commands                                                                                                                 | replaces                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `features/help`     | `help` (+ `/help`), `about`, `invite`; every page that isn't a command's, as `docsPages`                                 | `src/commands/{help,about,apdocs}.ts`, `src/slash/help.ts`                                                |
| `features/debug`    | `test` (+ `/test`), `success`, `error`, `warn`, `warn eventually`, `crash`, `restart`, `setautodeletelimit`, `/diagnose` | `src/commands/test.ts` (and its commented-out experiments), `src/slash/test.ts`, libfancy's `diagnose.ts` |
| `features/logging`  | `log enable/disable/download/reset` (+ the `downloadLog`/`resetLog` aliases)                                             | `src/commands/logging.ts`, `src/messages/logging.ts`                                                      |
| `features/emoji`    | `emoji restrict/unrestrict/inspect`                                                                                      | `src/commands/emoji.ts`                                                                                   |
| `features/speedrun` | `speedrun set/disable/rules`, `wr`, `leaderboard`, `pb`                                                                  | `src/commands/speedrun.ts`, `src/MessageBuilder.ts` (its last user), `src/messages/speedrun.ts`           |

Slash registrations keep their payloads (`/help`, `/test`, `/diagnose`; the boot test checks nothing is re-posted for the port; the docs commit changes three descriptions, one re-post each on deploy). No stored data changed shape.

## Commits

Pins first (`d8682b2`, `506173b`, `c5e1b72`, `1f80ff6`), then three framework commits, one port commit per feature, the fixes, the docs. Each commit message lists its behaviour changes and the tests it changed.

## Behaviour changes (each named in its commit)

- **Slash replies lose the old router's leading space** (`/help`): the old router put an empty result marker before slash answers.
- **/help shows text-only commands with the server's prefix** (`ip!set prefix`) instead of `@inter·punct set prefix`: the old `Info` started with that placeholder and swapped in the prefix when the database answered, which slash help rarely waited for.
- **Errors in framework commands are reported by the framework**: source `cmd:crash`, the server's id (deleted with its data), channel and user ids; was `ilt`, server `0`.
- **Framework interaction JSON** for `/test`, `/diagnose`: explicit `allowed_mentions` lists, `components: []`, no `"flags": 0`.
- **emoji unrestrict parses like every command**: missing/unknown emoji, unknown role and duplicate role names give the usual usage-and-error reply instead of unrestrict's own texts (one said "Could not find emoji with the ID ." with an empty id).
- **Guild-only commands in DMs** (emoji, wr, leaderboard, pb, speedrun rules) answer "This command cannot be used in a PM", not the longer PM error.
- The emoji audit log reason stays `@<display name>`: the review (`263a969`) put back main's behaviour with `ctx.user.displayName` from the message, no fetch.
- **/diagnose** names `/ticket diagnose` as text instead of a mention with one bot's hard-coded command id.
- **ip!restart** edits its "Restarting..." message instead of sending a new one and deleting the old (part of the fix below).
- **Docs** (`510010b`): every G11 entry of `plans/docs-content.md`: command texts, usage, argument descriptions, examples, common problems; the `/about`, `/help/emoji`, `/help/log`, `/help/speedrun` and all `/arg` pages and error overviews. The `/arg` overviews are quoted in every argument error, so expected texts changed in other groups' tests (dispatcher, framework, message-tools, settings, welcome-goodbye): docs text only.

## Bugs fixed

- **10** `ip!restart`'s follow-up never arrived: the marker had `<#channel>` (a stringified channel) and the reader in `bot.ts` used the process's discord.js cache and cut at a comma. Now a JSON marker; the first bot process to become ready deletes it and edits the message over REST (any process can). `src/bot/features/debug/restart.ts`, unit test `tests/unit/restart.test.ts` (the command exits the process, so no scenario test).
- **18** a speedrun time under 1 s printed "500s": the clock format dropped the seconds. Now "0.500s"; exactly zero is still "0s". `uptimeFormat` shares it (its "999 ms → 999s" case is now 0.999s).
- **19** (G6's) fuzzy role matches said "exact same name": the rewritten `/arg/role/multiple-found` overview ("More than one role matches that") fits both, so the KNOWN BUG test in settings.test.ts passes the right way and is renamed. G6 may still route fuzzy matches to `/arg/role/multiple-found-fuzzy` (kept, same text).
- **Custom commands could take a framework command's name** (`command add help` after help moved): `customcommands.ts` checks the framework's text names too (`46f50b4`).
- Subcommands without an explicit route shown as text-only: G7's port fixed this generally (slash forms are keyed by the full name); every slash form left in the old table is keyed by its command's real name (checked against the registration snapshot), so I added no second mechanism. My pin (help.test.ts, `/set prefix`) passed the right way after merging G7 and is renamed "/help shows a subcommand's slash form" in the merge commit.

After merging main with G7, `emoji restrict` takes G7's `arg.role({ fuzzy: true })`, as the old command did through the shared role parser (unrestrict stays exact, as before).

## Framework changes (additive, unit-tested; `plans/framework.md` updated)

- `Feature.docsPages` (web and error pages) registered with the old docs; duplicates refused.
- `ctx.docs`: `page`, `body`, `commandPath` (framework and old-router names), `toDiscord`. G7 added `ctx.docs` too (`page`/`toDiscord`, for `docsError`); the merge of main made it one field with all four methods, and `testCtx({ docs })` takes a `DocsLookup` (G7's form).
- Speedrun's embeds use B4's `embed()` (merged after B4; title and description `raw()`, byte-identical). G11's interim `Msg.embeds` was dropped in that merge.
- `arg.emoji` (`arg.number` is G8's, merged; G11's copy was the same parsing and was dropped); GuildState keeps custom emoji ids per guild (`hasEmoji`) and exposes `shardOf`.
- Facade: `typing`, `emoji`, `setEmojiRoles`. A text command's `defer` shows typing.
- Cherry-picked G7's `bd09df9` (exports `roleDisplay`, `escapeLikeOldRouter`) so both branches carry the same change.

## Files outside G11's scope (smallest changes)

- `src/slash/ticket.ts` (G5): `/ticket setup` routed to the old `help`; now a small handler showing the same page (pinned first).
- `src/commands/customcommands.ts` (G4): the framework-name check above.
- `src/commands/removed.ts` (G8): two `globalAlias` lines for the log aliases removed (they are the commands' own aliases now).
- `src/commands/fun/trivia.ts` (B2.3): imports `getURL` from `src/lib/getURL.ts`.
- `bot.ts`: the ready handler calls `reportRestart` (bug 10).
- `src/edge/policy.ts`: `GET /guilds/:guild/emojis/:emoji`; `tests/harness/fake-discord.ts`: the same route.
- `nix/module.nix` (StateDirectory without `interpunct/logs`), `nix/tests/vm.nix` (its check), `src/paths.ts` (comment): the dead log-file code. Nothing deletes folders. `nix fmt -- --ci` passes on both files.
- `messages.ts`: the `logging` and `speedrun` lines of the merge list.
- `src/bot/features/settings/index.ts` (G7): `/help/configuration` moved into its `docsPages`; `src/commands/settings.ts` deleted (`index.ts` import line).
- Tests: `error-reports.test.ts` (framework report shape), `slash-commands.test.ts`, `custom-commands` unchanged, settings/dispatcher/framework/message-tools/welcome-goodbye (docs text only).

## Follow-ups

- **/ping** stays on the old route: its text command `ping` is G10's (`fun/simple.ts`), and a top-level name moves whole. `src/slash/ping.ts` goes with G10.
- The DG renderer writes "here"/"everyone" in docs text with a zero-width space (its @here guard); invisible in Discord, but it is in every reply that quotes docs (e.g. "I need a channel he​re"). Phase 5's Markdown docs or a renderer fix.
- `src/messages/emoji.ts` (framework-owned) keeps its command texts, now unused except `success`/`failure`; prune with D1.
- `Database.getLogEnabled/setLogEnabled` stay for log disable/reset. The docs entry suggests one notice for all four log commands (it would drop the stored flag): an owner choice.
- A hidden docs flag (debug and owner commands still have public pages), and `/diagnose` has no page (`page: false`) and still links discord.gg/HVWCeXc instead of interpunct.info/support.
- Speedrun's embed description keeps the old tab indentation ("\n\tgg\n\t").
- The help example and several speedrun examples are hand-written descriptions, not recorded (`src/docs/examples.ts`); DOC2.

## Checks

At every commit: `npm test`, `npm run lint`, `npm run knip`, `npm run format:check` (one commit was folded into the next before pushing because it didn't type-check alone; `data-deletion` failed once under load and passed on rerun, a known flake). After merging `main` at `5df5280` (B3, B2.2): 632 tests on SQLite and on Postgres 16. After merging `main` at `5c7c06d` (G7, F1): 661 tests (1 skipped) on SQLite, 662 on Postgres 16. Final, after merging `main` at `c029639` (vote deleted): 656 tests (1 skipped) on SQLite; that merge changed only texts (vote out of the help overview) and the registration snapshot (local server, `TEST_PG_URL`, with `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1` as CI).

### Reconcile with B4, G8 and the review (`9f8c3c4`)

Merged `claude/cleanup-G11-review` (`6bc6168`: the audit-log display name, and G8's alias-aware `commandDocsPath` for `{CmdSummary|…}` and the website) and `main` (B4, G8). Speedrun on B4's `embed()`, one `arg.number` (G8's), the facade/`testCtx`/`text.ts` as a union, `ctx.docs.commandPath` is main's `commandDocsPath`. Checks at `9f8c3c4`: `npm test` 733 passed + 1 skipped on SQLite, 734 on Postgres 16; lint, knip, format:check; `npm run website:build` (248 pages, links OK).

`plans/framework.md` on main has three lines starting with `\0SPLIT\0` or `\uFFFDSPLIT\uFFFD` (around §2.4, §2.7): left as main has them, for whoever wrote them.
