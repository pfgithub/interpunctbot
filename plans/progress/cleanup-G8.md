# G8: channel tools on the framework

_Branch `claude/cleanup-G8`. `plans/framework.md` §3.3, group G8: `/purge`, `/slowmode`, `/spoiler`, text `purge`/`slowmode set`/`send`/`spoiler`, the removed-command notices. Known bug 15 fixed, plus two bugs found on the way._

## What changed

| commit                                               | what                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `5651ff2` Tests: pin the channel tools               | `tests/scenarios/channels.test.ts` grows from 14 to 36 tests: purge (one message, whole numbers, old messages one at a time, the slash form, Discord's refusal), slowmode (text channels only, 0s, the audit log reason, argument errors, slash), send (every channel failing, `channels sendMany`, permissions), the text spoiler, the removed notices and their help pages, the three registrations. Two `KNOWN BUG` tests. The fake Discord takes a message id (an old snowflake). |
| `fe834e3` … `a09c6d8` framework (6 commits)          | below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `7372079` Fix: known bug 15                          | on the old code, before the port                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `69c645a` Fix: send to another server                | on the old code, before the port                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `6c58ff3` Channel tools onto the framework           | `src/bot/features/channels/{index,purge,slowmode,send,spoiler,removed}.ts` replace `src/commands/{channels,send}.ts`, libfancy's `spoiler.ts`, `src/slash/{purge,slowmode}.ts` (and their SCM table lines), `src/messages/channels.ts` (its `spacing` texts were dead), and three notices from `src/commands/removed.ts`. Docs text and registrations unchanged in this commit.                                                                                                       |
| `bc147ab` Docs examples: record the final reply      | the DOC1 finding: the text recorder took the first bot message, so purge's example showed "Deleting 3 messages...". It now waits until the bot is quiet and takes the first new message still there.                                                                                                                                                                                                                                                                                  |
| `8be3bce` unit tests                                 | `tests/unit/features/channels.test.ts`: purge's bulk/one-by-one/progress deletes and count checks, send's channel choice, `humanList`                                                                                                                                                                                                                                                                                                                                                 |
| `9530aa6` Fix: help finds framework commands by name | found by the port (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `83d8661` Docs                                       | purge, slowmode set, send, spoiler and `/help/channels` from `plans/docs-content.md`; the text spoiler's page moves to `/help/channels/spoiler`                                                                                                                                                                                                                                                                                                                                       |
| `6f417be` plans/framework.md                         | §2.4, §2.6, §2.7                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| merge                                                | `main` with B2.2 and B3 (conflicts were unions; B3's `src/dispatcher.ts` now fills the text message's content and attachments)                                                                                                                                                                                                                                                                                                                                                        |

### For the reviewer

- **purge** (`purge.ts`, 140 lines): one `run` for both forms. The progress refresher is a `done` flag and one timeout, so a refresh in flight when the deletes finish can't schedule another (the old code could, and then edited a deleted message). Errors of the refresh are logged, not swallowed.
- **send** resolves channel mentions against `GuildState`, this guild only; no discord.js `mentions.channels`.
- **spoiler** is two definitions of one name (`slash: false` / `text: false`): the forms take different arguments and do different things today (text: your text hidden too, deletes the command; slash: only the file). Unifying them is a product change, not done.
- **Removed notices**: `spaceChannels`, `channels spacing`, `listRoles` moved, and `vote`, `vote2`, `spyfall` (added on `main` during the task) after the last merge. The `settings …` notices **stay on the old router**: `src/commands/removed.ts` also holds G9's aliases `settings events welcome`/`goodbye`, and the framework refuses a name that shares its first words with an old router name (`settings` vs `settings events welcome`). Once G9 drops or ports those aliases, the rest can move (follow-up).
- No `any`, no `@ts-expect-error`, no commented-out code in the feature (the old files had a commented-out `purge until` and a dead `@CommandDocumentation` block).

## Behaviour changes (each named in its commit)

1. purge deletes its progress message **before** it replies (a handler's answer is sent after it returns); before, the reply came first.
2. `/purge count:0` says ``…such as `ip!purge 25` `` (the guild's prefix). The old `Info` raced the prefix lookup on slash and usually printed `` `@inter·punct purge 25` ``.
3. `/spoiler`: the defer has no `"flags": 0` (the same to Discord); an attachment missing from the resolved data (Discord always sends it) answers `× Error: error in argument [no attachment given]…` instead of libfancy's "Internal error - Could not find attachment?".
4. Interaction replies carry the framework's full `allowed_mentions` (`users: []`, `roles: []`) and `components: []`: nothing changes for users.
5. Docs (`83d8661`): new summaries, descriptions, usage lines, argument texts, examples and common problems; the usage line in slowmode's argument errors is `ip!slowmode set <channel> <duration>`; one re-post of `/purge`, `/slowmode`, `/spoiler` on deploy (descriptions only; option types and names unchanged, `/slowmode`'s duration still has no suggestions).
6. `ip!help channels sendmany` (an alias) no longer finds the send page: the name lookup knows a framework command's name, not its aliases. `ip!help send` works.
7. Removed-command notices (orchestrator's request, its own commit): the version is optional and the new removals (vote, vote2, spyfall) have none ("The command `ip!vote` has been removed."); the double space in "removed as part of" is gone from every notice (framework and old router); spyfall's reason is "It hadn't worked for a long time." The older removals keep their version text.
8. A custom prefix in the removed-command text isn't escaped any more (the old `safe` escaped it, which showed backslashes inside the code span).

## Bugs fixed

- **Known bug 15**: the purge progress ratio divided all deleted messages by the old ones only, so with both kinds it passed 100% and `" ".repeat(-n)` threw: the progress message was never updated. Now deleted over all. Test renamed: "the progress bar counts every message, bulk-deleted ones too".
- **New, security**: `send` posted to a channel of **another server**: discord.js resolves `<#id>` against every channel the process has, so someone with Manage Channels in one server could make the bot post in any other server it's in. Now only this server's channels count. Test: "only to channels of this server".
- **New, caused by ports**: `{CmdSummary|…}` (on `/help/channels`, `/help/administration`) and the website build looked commands up only in the old registry, so a ported command showed "— Error :(" in help and failed the docs build ("links to missing docs pages"). B2.1's commands had no pages, so it didn't show before. `NewRouter.commandDocsPath(name)` finds old and framework commands; help.ts, parseDiscordDG.ts and sitegen.ts use it. The docs build (`node built --gen-docs`) passes.
- DOC1's purge example recording (above).

## Framework changes (additive, unit-tested, own commits)

- `arg.number({ integer })`: text reads any number as the old router did; slash registers an integer or number option.
- `arg.attachment` (slash only; `command()` refuses it with a text form).
- `arg.duration({ autocomplete: false })`: keeps `/slowmode set`'s registration without suggestions.
- `Msg.files` (name, bytes, content type, alt text), sent with channel messages, edits and interaction replies (`Responder.sendRaw(value, files?)`, which `InteractionHelper` already implemented). **For B4:** a minimal additive field in `message.ts`; no embeds/selects were added.
- `none` on text: no reply.
- `ctx.textMessage` (text only): id, content, attachments. `TextMessage` gained `content` and `attachments` (filled in `src/dispatcher.ts` after the B3 merge).
- `DiscordFacade`: `messages`, `deleteMessages` (one alone, several in bulk, as discord.js's `bulkDelete`), `edit`, `setSlowmode`; `testCtx` records them in `calls`.
- `Command` type exported from the framework index.

## Files outside the group (smallest changes)

- `src/bot/framework/{args,command,context,index,interactions,message,response,runtime,testing,text}.ts`: the framework changes above.
- `src/dispatcher.ts` (B3's): content and attachments in `textMessageOf`.
- `src/commands/help.ts` (G11's), `src/NewRouter.ts`, `src/parseDiscordDG.ts`, `src/docs/sitegen.ts`: `commandDocsPath`.
- `src/lib/text.ts`: `humanList` added (same rule as `messages.ts`'s `andlist`/`orlist`, so the feature doesn't import `messages.ts`).
- One-line entries: `src/bot/features/index.ts`, `src/SlashCommandManager.ts` (two imports, two table lines), `src/fancy/fancyuser.ts`, `messages.ts`, `src/commands/channelmanagement.ts`.
- Tests: `tests/harness/fake-discord.ts` (a message may take its id), `tests/scenarios/docs-examples.test.ts` (G11's: the recorder), `tests/scenarios/framework.test.ts` (compared a framework argument error with slowmode's as an old command: now with pinbottom's), `slash-commands.test.ts` (the `/spoiler` expectations above), snapshots of boot, help, misc, registration-order.

## Checks

- `npm test`: 671 passed on SQLite and on Postgres 16 (`TEST_PG_URL`, local server, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`), after merging `main` at `b213799` (B2.2, B3, G7, F1); 665 on SQLite after merging `4be977b` (vote/spyfall notices) and moving those notices. One SQLite run before the last fixes had `timed-events.test.ts` "purges completed events older than 7 days" fail once under load; it passed alone twice and in the next full runs.
- Every port and fix commit ran the full suite; framework-only commits (unused code until the port) ran the unit tests and the type-check. The help-lookup commit was checked in a separate worktree.
- `npm run lint`, `npm run knip`, `npm run format:check`: clean.
- `node built --gen-docs`: 224+ pages, no missing links (it failed after the port commit until `9530aa6`).

## Follow-ups

- **G9**: drop or port the aliases `settings events welcome`/`goodbye` in `src/commands/removed.ts`; then the `settings …` notices (and `settings`/`settings events`) can move into `src/bot/features/channels/removed.ts` (G8 code, ten lines).
- Hidden docs (`docs.hidden`, DOC1's recommendation) for the removed notices: they still have pages under `/help/depricated/` and `/help/removed/`.
- `docs: { page: false }` commands don't set `slashFormOfTextCommand`, so `/help/channels/spoiler` shows only the text form though `/spoiler` exists (framework, small).
- Help by alias (`ip!help channels sendmany`): `commandDocsPath` could also know framework aliases.
- `messages.ts`'s `andlist`/`orlist` can use `src/lib/text.ts`'s `humanList` (whoever next touches `messages.ts`, or D1).
- Product issues left as they were (docs-content "Hard to document"): "Succesfully"/"deleted 1 messages"; purge doesn't check the bot's Manage Messages first and leaves the progress message behind on Discord's refusal (pinned); text purge counts the command message, slash doesn't; slowmode's 6 h cap isn't checked (Discord's error shows as "does not have some of the permissions"); send's links to interpunct.info pages that don't exist; send strips mentions even for people with Mention Everyone.
- In a help list, a framework command's summary line is its whole description (as for old commands); with docs-content's longer descriptions the lists get long. A summary/description split in the docs model (DOC2 or Phase 5).

## Reconcile with B4 (after the review)

Merged main with B4, then the review branch (`67c64ae`: help finds framework commands by their aliases too, which undoes behaviour change 6).

- G8's `Msg.files`/`MessageFile`/`wireFiles`, its `DiscordFacade.edit`, its `Responder.sendRaw(…, RawFile[])` and its `arg.attachment` with its slash-only check are gone; the code uses B4's (`Upload` with `spoiler: true`, `edit(View)`, `WireFile[]`/`filesOf`, the raw `APIAttachment`, so spoiler reads `content_type`). B4's text reply sends files. G8's unit tests of the dropped pieces went with them.
- Kept: `messages`, `deleteMessages`, `setSlowmode`, `ctx.textMessage` (next to B4's `input`; `TextMessage.content`/`attachments` are optional so test fakes needn't fill them), `none` on text, `arg.number`, `duration({ autocomplete: false })`, the `Command` export.
- `/spoiler`'s attachment ids are numbers (`0`), as B4 sends them; libfancy sent `"0"`. Discord takes both.
- Review should-fix: purge logs a failed delete of its progress message instead of answering with an internal error (unit test).

Checks at the reconciled head: `npm test` 708 passed + 1 skipped on SQLite, 709 passed on Postgres 16; lint, knip, format:check clean.
