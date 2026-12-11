# G4: custom commands and quote lists on the framework

_Branch `claude/cleanup-G4`. `plans/framework.md` §3.3, row G4: `/command`, the text `command …` and `lists …` commands, running custom commands (text, quote list, panel), in `src/bot/features/customCommands/`._

## What moved

| before                                                                              | after                                                                                                                                                                    |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/commands/customcommands.ts` (command add, the custom commands page)            | `features/customCommands/commands.ts` (all five commands), `pages.ts` (both pages, as `docsPages`)                                                                       |
| `src/commands/quote.ts` (lists list/add/edit, command remove, `handleList`)         | `commands.ts`, `lists.ts` (running a quote list)                                                                                                                         |
| `src/messages/lists.ts` (and its `messages.lists` entry)                            | `texts.ts` (the same texts, taking the prefix instead of an Info; the unused `failed_to_get_list` dropped)                                                               |
| `src/slash/command.ts` (the SCM table entry)                                        | the commands' own slash forms; the registered `/command` payload compares equal to the old one before the docs commit                                                    |
| custom command dispatch in `src/events/customCommands.ts` (`unknownCommandHandler`) | `run.ts`: the feature's text fallback (below); the file keeps the help-page fallback and the unknown reply, moved to `src/events/unknownCommand.ts`                      |
| the `sendpanel` branch (paneleditor + raw `client.rest.post`)                       | `sendPanel(ctx, name)` in `src/commands/fun/buttongames/sendPanel.ts` (G3's area), the interface agreed with G3                                                          |
| `/command` slash table entry, old-router registrations and aliases                  | `command add`, `command remove` (+ `lists remove`, `list remove`), `lists list` (+ `list lists`, `command list`; `/command list`), `lists add`, `lists edit` (text only) |

Stored data keeps its shape: `searchablePastebins` through `Database.getCustomCommands`/`setCustomCommands` (`storage.ts`), which still read the old `quotes` column as the list `quote` and bare pastebin ids as lists, and write every entry in today's shape (pinned by "lists stored by older versions"). No migration.

The feature: 631 lines with the adapter (commands 275, lists 107, texts 62, pages 60, run 41, storage 21, index 21, sendPanel 44), replacing 646 lines of old code (quote 364, customcommands 61, the custom half of `events/customCommands.ts` ~70, lists messages 69, slash table 20) plus the slash bridge's part.

## Commits, in order

1. **Pins** (`0c80e8c`): `custom-commands.test.ts` grew from 10 to 34 tests (backtick names and their quirks, argument errors, DMs, permissions, what is stored, the old data shapes, `single`, numbers past the end, `quickread`, typing, panel commands and their three errors), new `custom-commands-slash.test.ts` (5 tests: the `/command` payload, add/remove/list on slash). KNOWN BUG tests for three bugs.
2. **Framework** (each with unit tests): text fallbacks (`e13eaeb`), `arg.backtick` (`1d776d1`), the facade's `typing`/`deleteMessages` and `ctx.docs.commandPath` with G11's and G8's shapes plus `reply(…, { deleteAfter })` (`7a78b01`), one `textCtx` for commands and fallbacks (`edf6fb6`).
3. Test helper: embeds compared with sorted keys (`f611e3f`; the framework's `embed()` writes keys in another order than `EmbedBuilder`; values identical).
4. **The port** (`eacfe28`).
5. **Fixes**, one commit each (below), then the **docs** (`7d0a155`), the pages as `docsPages` after G11 merged (`6af2c4e`), the `unknownCommand.ts` move (`5f94bc2`), `plans/framework.md` (`8f1f0d0`). Main merged three times (G8, G11 and the queue).

## Behaviour changes

Each named in its commit; tests changed for these only.

- `/command list` loses the old router's leading space on slash (as G11's `/help`).
- Text replies are the framework's JSON (`components: []`, no discord.js `tts`/`enforce_nonce` defaults). One test now compares content and `allowed_mentions` only.
- The slash form of `lists list` is recorded under its own name instead of its alias `command list`, so help and the site show `/command list` for `lists list`.
- Docs: new summaries, descriptions, argument descriptions, examples, the group description and both pages (`/command` is re-posted once on deploy); command add's usage line in argument errors reads `<name> <text>`.
- `lists add`'s duplicate error suggests `command remove`, not `lists delete` (which doesn't exist).
- Not visible: a quote list no longer waits one second before finishing unless `quickread` deletes its reply; a panel command fetches the runner's member over REST (the old path had it from the message); an error inside a custom command is reported as `fallback:custom_command`.

## Bugs fixed (pinned as `KNOWN BUG` first)

1. `command remove` was case sensitive (`command remove FAQ` → "There is no list named FAQ"): tries the name as typed, then lower case (`54a3385`).
2. `lists list` with nothing showed the markup `{Command|lists add}`: rendered as help renders commands (`86850d7`).
3. `lists add` accepted a built-in command's name, which then never ran: refused as `command add` does (`0325d5f`).
4. Found during the port: `Info.tag` escaped `\ { | }` in values with `"\\$1"` without a group, so `command add a|b` answered "Try it with `ip!a$1b`": escaped with the matched character now (`fa98918` pin, `7c7e6b6` fix).

Kept: G11's "command add accepted framework command names" fix. `command add` and now `lists add` check `ctx.docs.commandPath(name)`, which knows framework and old-router names.

## Framework changes

All additive, small, unit-tested (`tests/unit/framework/text-fallback.test.ts`, `args.test.ts`), documented in `plans/framework.md` §2.2, 2.4, 2.6, 2.10.

- **Text fallbacks**: `Feature.textFallback: { usageName, run(ctx, commandText) }`. `src/dispatcher.ts` asks `framework.runTextFallback` after the command registry and before the help-page fallback and unknown reply; the first answer (`undefined` passes) is sent as a text command's answer and counted under `usageName`; errors are reported as `fallback:<usageName>` with the old internal-error text. `none` on text sends nothing (as G8 also made it).
- **`arg.backtick`**: argumentparser.ts's kind, quirks included (backticks count only with text after them on the same line), for G6's `quickrank add named` too.
- **`reply(…, { deleteAfter })`**: a text reply deleted that long after it's sent; interaction replies refuse it.
- The facade's `typing` and `deleteMessages`, a text `defer` showing typing, and `ctx.docs.commandPath`: copied from G11/G8 with the same shapes while they were in review, so the merges were unions.

## Files outside G4's scope

- `src/dispatcher.ts` (B3's): one block that calls the text fallbacks, and the import of the moved `unknownCommand.ts`.
- `src/commands/fun/buttongames/paneleditor.ts` (G3's): `displayPanel`'s `info` parameter narrowed to the fields it reads (`guild`, `message.member`), a type-only change, so the adapter can pass discord.js's guild and member.
- `src/commands/fun/buttongames/sendPanel.ts` (new, G3's area): the thin `sendPanel(ctx, name)` adapter over today's panel code. It uses discord.js's `client` (guild from the cache or REST, the member over REST) and posts the panel with `client.rest` as before; G3 replaces it with its feature's export of the same signature.
- `src/bot/framework/**` (above), `tests/unit/framework/fwharness.ts` (a `fallback()` helper; typing and deletes recorded), `tests/scenarios/security.test.ts` (its custom command rows: the `lists delete` text).
- `index.ts`, `messages.ts`, `src/SlashCommandManager.ts`, `src/bot/features/index.ts`: one line each.

## Follow-ups found

- `sendPanel` (G3): today's code checks that the **runner** may give every role on the panel (Manage Roles and a role at least as high, `comparePositionTo >= 0`), but the button itself re-checks nothing (known bug 1, G3's). The adapter keeps both; G3's port decides.
- Product questions from `plans/docs-content.md`, left as they are and pinned: `lists edit` turns a text command into a list ("lists edit turns a text command into a list"); custom commands have no edit; they run only as text commands; a pastebin "URL" is any 8 letters or digits in a row; a download failure is an internal error, not the old unused "Failed to download list" text; the first stored name the text starts with wins (in storage order, not the longest); error replies link `interpunct.info/lists` (a redirect to `/help/customcommands/quotes`, so not broken).
- The backtick parser's quirk (a newline after the backticks makes the first word the name, `` `my `` in the test) is pinned, not fixed: G6's `quickrank add named` shares the parser, so a fix should be one decision for both.
- `lists add`/`lists edit` keep one text argument split in the handler (exact whitespace behaviour of the old passthrough); their docs list name and link separately in the usage.

## Checks

- `npm test`: 770 tests on SQLite (769 + 1 skipped) and 770 on Postgres 16 (local server, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`), after merging `main` at `d466e0d`.
- `npm run lint`, `npm run knip`, `npm run format:check`: clean on every commit. `npm run docs:gen` generates the pages (225).
