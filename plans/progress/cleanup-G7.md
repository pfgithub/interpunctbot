# G7: settings and autoban on the framework

_Branch `claude/cleanup-G7`. Port group G7 of `plans/framework.md` §3.3: all of `/set` (with `set fun`), the text `set …` commands and their aliases, `fun enable|disable`, and the text-only `autoban add|list|clear`, slash and text forms together. Also the M1 review follow-up in `src/stats.ts`._

## What moved

| from                                                                                                                 | to                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/commands/settings.ts` (583 lines: five commands, three autoban commands, ~400 lines of commented-out 2018 code) | `src/bot/features/settings/{index,commands,storage}.ts`, `src/bot/features/autoban/{index,commands,storage}.ts` |
| `src/commands/fun/settings.ts` (`fun enable                                                                          | disable`, plus stray minesweeper comments)                                                                      | `settings/commands.ts` (`fun`, slash `/set fun`) |
| `src/slash/set.ts` (the `/set` slash table entry)                                                                    | the framework's slash payload from the commands (`slash: { name: … }` renames)                                  |
| `src/messages/settings.ts` (its autospace and `*_usage` texts were already unused)                                   | the texts that were used, in `settings/commands.ts`                                                             |
| `fun_has_been_enabled`/`fun_has_been_disabled` in `src/messages/fun.ts`                                              | `settings/commands.ts`                                                                                          |

- `src/commands/settings.ts` now only registers the `/help/configuration` page (rewritten from `plans/docs-content.md`), until features can declare docs pages (G11's `docsPages`).
- `src/events/autoban.ts` stays a member listener (B3 owns `events.ts`), now reading the words through `features/autoban/storage.ts`; it no longer takes a `Database` or calls the no-op `Database.addError` when it can't ban. It still runs before the welcome message, and a throw still stops the welcome (unchanged, pinned).
- Stored data keeps its shape: the same `guilds` columns through `Database`'s cached row (`prefix`, `managebotrole` JSON, `failedPrecheckMessages`, `unknownCommandMessages`, `funEnabled`, `nameScreening2`), pinned by tests on both databases.
- The `/set` registration is the same command for the deploy sync: only the `default_member_permissions: null` the old table put on each subcommand is gone, which `normalizeSCO` drops. The docs commit then changes its descriptions (one re-post of `/set` on deploy).

## Commits

1. **Tests: pin settings and autoban before the port.** Text: every subcommand's refusals, usage errors (missing, wrong, extra words), values in any case, stored values; `set managebotrole` not-found and same-name errors and stored JSON; autoban's permission order per subcommand, the bot's Ban Members, the parsing of the word list (first line counts, blanks dropped, duplicates kept, escaping); every settings command in DMs; `fun` usage and refusal; autoban before the welcome message. Slash (new `settings-slash.test.ts`): every `/set` subcommand, its private refusal, what it stores; one `KNOWN BUG`.
2. **Fix: `/set prefix` with only spaces names the server's prefix** (the bug below).
3. **Framework: `arg.oneOf`, and fuzzy role names** (below).
4. **Framework: `docsError`** (below).
5. **Framework: export `roleDisplay` and `escapeLikeOldRouter`.**
6. **Settings and autoban onto the framework**, old code deleted.
7. **Docs** from `plans/docs-content.md`.
8. **Tests: quote camelCase columns** (my new pins used unquoted column names, which Postgres folds).
9. **Stats: read only configured guild rows** (M1 follow-up).

## Behaviour changes

All in commits that name them; no expected output changed in the port commit except these wire-level ones:

- **Known bug fixed** (commit 2): see below.
- **Help shows `/set prefix` as the slash form of `set prefix`** (and the other set subcommands): the old `collectSlashForms` keyed them by the last word (`prefix`), the DOC1 follow-up "subcommands without an explicit route show as text-only". Fixed for G7's commands by the port.
- **Interaction replies** carry empty `allowed_mentions.users`/`roles` and `components` lists (the framework's wire format; Discord reads them as absent). One inline snapshot in `slash-commands.test.ts` changed for that.
- **Docs** (commit 7): summaries (now the slash descriptions), usage lines, argument descriptions, examples and common problems from `plans/docs-content.md`; the rest of each description is `extendedDescription`, so usage errors and command lists keep the one-line summary. Usage errors quote the new usage lines (`ip!set showerrors <always, admins or never>` was `ip!set ShowErrors <always|admins|never>`). The `/set` group description is "Change inter·punct's settings for this server." (docs-content had none; was "Configure bot").
- Not visible in tests: usage results count refusals as `denied` and bad arguments as `usage` as every framework command does (the old router did the same for these).

## Bugs fixed

- **`/set prefix` with only spaces named `@inter·punct ` as the current prefix** (found while pinning; `KNOWN BUG` test, then fixed in its own commit on the old code before the port): an interaction's `Info` sets `info.prefix` only once the guild row has loaded, so a fast refusal quoted the placeholder. It now reads the server's prefix. The same race can affect any old-router command that prints `info.prefix` in a slash reply before its first database read; the framework always reads the prefix from the settings.
- **M1 follow-up: `stats.ts` `configured()`** read every `guilds` row every 15 minutes. The query now leaves out rows where every column it reads is a default; the counting in JavaScript is unchanged. New test pins the exact counts per feature (default rows, turned-off settings, one row per feature); it passes on the old query too.

## Framework changes (additive, own commits, unit-tested, `plans/framework.md` updated)

1. `arg.oneOf({ description, values: { value: choiceName } })`: argumentparser.ts's enum (one word, any case, on text; slash `choices` with their own names; `Expected a | b, got c` on `/arg/enum/not-found`).
2. `arg.role({ fuzzy: true })`: a name that matches no role exactly is looked up among similar names with argumentparser.ts's fuse.js options and order (highest role first, then the older role); several are `/arg/role/multiple-found` with the fuzzy wording. Opt-in so the ported role arguments keep theirs. Every old-router role argument is fuzzy, so G3/G6 ports will want it.
3. `docsError(ctx, path)` and `ctx.docs`: `Info.docs(path, "error")`, an error answer from an `/errors/…` page rendered for the surface with the server's prefix and a link (autoban add without words).
4. `roleDisplay` and `escapeLikeOldRouter` exported to features (replies that keep `messages.role` and `safe` wording).

Nothing here needs embeds or selects (B4).

## Files outside the group's

- `index.ts`: one line, `autobanOnJoin` no longer takes the `Database`.
- `messages.ts`: the `settings` entry removed. `src/messages/fun.ts` (G10's): the two fun on/off texts removed.
- `src/SlashCommandManager.ts`: the `set` import and table entry removed. `src/commands/fun.ts`: the `./fun/settings` import removed.
- `src/bot/features/index.ts`: `settings`, `autoban` added.
- `src/bot/framework/{args,context,docs,index,testing}.ts`, `tests/unit/framework/{args,docs}.test.ts`, `plans/framework.md`: the framework changes above.
- `src/stats.ts`, `tests/scenarios/stats.test.ts`: the M1 follow-up assigned to G7.
- Snapshots: `registration-order` (old router entries gone, `/set` registered after the old table's commands, slash forms keyed by full name, startup warnings about `set` gone, new descriptions), `boot` (descriptions), the `/set prefix` inline snapshot in `slash-commands.test.ts` (wire format).

## Checks

- `npm test`: 573 tests on SQLite and on Postgres 16 (`TEST_PG_URL`, local server, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1` as CI) after merging `main` (`4db168b`).
- `npm run lint`, `npm run knip`, `npm run format:check`: clean. The full suite ran after the pins, after the port and after the docs commit; the framework and bug-fix commits ran their affected tests and lint.

## Follow-ups

- **Known bug 19** (several fuzzy role matches also show the "exact same name" text) now lives in the framework's `role({ fuzzy: true })`, faithfully ported; its `KNOWN BUG` test is still in `settings.test.ts`. Owner stays G6 (role arguments): the fix is an error page for "several similar names" (`/arg/role/multiple-found` describes exact matches).
- `/help/configuration` is registered from `src/commands/settings.ts` until features can declare docs pages (G11): move it into the settings feature then.
- The autoban member listener moves onto framework member hooks once B3 lands (`src/events/autoban.ts`).
- `fun enable`'s reply hard-codes `ip!` and a text command ("Try it out with `ip!connect4`"), also on slash and in servers with another prefix (docs-content audit). Unchanged here; a UX fix for G10 or the UX overhaul.
- `Database.addError` still has callers in `src/events/welcome.ts` (G9/D1).
- Product gaps from docs-content, unchanged: the bot manager role can't be removed; no command shows the current settings; autoban can't remove one word and silently skips members it can't ban; the "permisison" typo in every old-router permission text (framework-wide, its own change).
