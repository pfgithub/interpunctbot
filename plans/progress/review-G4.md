# Review: G4 (custom commands and quote lists)

_Independent review of `claude/cleanup-G4` at `e0be95d` (up to date with `main` `d466e0d`). The review branch is `claude/cleanup-G4-review`: G4's branch plus one fix and this file._

## Verdict: BETTER than main

The port matches main in what users see, apart from named changes: four bug fixes (each pinned first) and the docs rewrite. It removes about 650 lines of old-router code. The framework additions are small and have unit tests. I found one regression in the framework's new `deleteAfter`, small enough to fix here (below). Nothing else must be fixed before merge.

## Must-fix (fixed on this branch)

1. **`deleteAfter` bulk-deleted a split reply** (`de4e703`). `TextReplies.send` passed every part of a reply to `deleteMessages`. With more than one id, that is a bulk delete, and a bulk delete needs Manage Messages even for the bot's own messages. Main's `handleList` deleted each message with `m.delete()`, which needs no permission. Case: `ip!list quickread`, the bot lacks Embed Links (so the quote is sent as plain text), the quote is over about 1,990 characters (so the reply is split), and the bot lacks Manage Messages. Main deletes the reply; the branch answered with the missing-permissions error. Each part is now deleted on its own. New unit test in `text-fallback.test.ts`; no expected output changed.

## 1. Parity

**Pins against main's code.** I put the branch's final `custom-commands.test.ts`, `custom-commands-slash.test.ts` (with its snapshot) and `security.test.ts` on top of `origin/main` and ran them. 38 pass. The 10 that fail are each a named change:

| failing on main                                         | change                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `/command` payload snapshot                             | docs descriptions (7d0a155)                                                    |
| slash "add and remove need Manage Server; list doesn't" | `/command list`: leading space dropped, empty-list markup rendered             |
| slash "remove and list"                                 | `/command list`: leading space dropped                                         |
| command add argument errors                             | usage line `<commandname> <text...>` → `<name> <text>` (docs); nothing else    |
| `a \| in the name shows in the reply`                   | Info.tag `$1` fix                                                              |
| `a name typed with capitals is found`                   | case fix                                                                       |
| `with none, the reply says how to add one`              | empty-list markup fix                                                          |
| lists add argument errors                               | `lists delete` → `command remove`                                              |
| `lists add refuses a built-in command's name`           | built-in name fix                                                              |
| security "prototype keys"                               | the two `list` rows, `lists delete` → `command remove` only (checked the diff) |

I also checked how the backtick error's body reads. With the usage line set back to main's, the branch's expected text passes on main. So "I need a name he​re…" and "That name has a character I can't use…" are main's text (G11's `/arg` pages read by the old router), not a change made here. The zero-width space in "he​re" comes from the framework's existing escaping, and main's channels snapshots show the same.

**The pins at `0c80e8c`** pass on today's main except for that backtick error. The old router changed it when G11 merged after the pins were written, and the merge commit `0ec5844` names it.

**Registration body.** I diffed main against the branch in `registration-order.test.ts.snap` and `boot.test.ts.snap`. The differences:

- new descriptions (docs);
- `default_member_permissions: null` dropped on the subcommands and `options: []` dropped on `list`; the sync's `normalizeSCO` treats both as absent, and Discord ignores the former on subcommands;
- `/command` comes later in the bulk list (framework commands are registered after the SCM table);
- `/command list` is recorded under `lists list`, not its alias.

The deploy re-posts `/command` once, as the report says.

**Help-page fallback.** I wrote a probe test and ran it on main and on the branch: `ip!customcommands`, `ip!customcommands quotes`, `ip!help customcommands`, `ip!lists`, `ip!command`. The output is the same on both, apart from the rewritten page text (named, 7d0a155). Order is unchanged: command registry, then custom commands, then help pages, then the unknown reply. The framework puts its pages into `nr.globalDocs` (runtime.ts), so `unknownCommand.ts` still finds them.

**Usage keys.** Unchanged:

- text: a custom command is counted as `custom_command`; aliases count under `lists list`;
- slash: `/command list` is still counted by its path `command list`;
- custom commands' events: `countEvent("custom_command", type)`.

**Permissions.**

- add, remove, lists add and lists edit: `{ guild, runner: manage_bot }`. In DMs this gives the same text, "This command cannot be used in a PM".
- lists list: open, with its own PMs text. Pinned.

Not testable here: `/command` in a DM. The harness can't send a DM slash command. By the code, both paths answer "This command cannot be used in a PM".

## 2. Stored data

No migration. `storage.ts` goes through `Database.getCustomCommands` and `setCustomCommands`, which this diff doesn't change. Two tests seed main-era rows with raw SQL and pass on main and on the branch, on SQLite and on Postgres:

- "lists stored by older versions": the `quotes` column and a bare pastebin id, then written back in today's shape;
- "a list without a pastebin id".

Existing names are stored lower case. `command remove` tries the exact name first, so a name stored any other way can still be removed. Running a custom command compares names in lower case, as main does.

## 3. Pin first

The KNOWN BUG tests come before their fixes:

- `0c80e8c`: three bugs;
- `fa98918`: Info.tag's `$1`.

Each fix commit renames and flips its own test only. The other changed expectations are the named ones in the table above. In `security.test.ts`, only the two `list` rows change (`lists delete` → `command remove`).

## 4. Named behaviour changes: acceptable

- `/command list` loses its leading space. That space was an artefact of the old router, and G11's `/help` already dropped it. Acceptable.
- Text replies use the framework's JSON (`components: []`, no `tts`/`enforce_nonce`). Discord treats these the same. The test now compares only content and `allowed_mentions`, and that test passes on main too.
- `lists list`'s slash form is recorded under its own name. Only help and the website change: `lists list` now shows `/command list`, which is correct.
- `lists add`'s duplicate error now says `command remove`, because `lists delete` doesn't exist. This is a bug fix, pinned and named.
- The one-second wait now happens only with `quickread`. It was never visible: the reply was sent before the wait.
- A panel command fetches the runner's member over REST. discord.js serves `guilds.fetch` and `members.fetch` from its cache first, so there is at most one `GET /guilds/:guild/members/:user` per use. The edge policy allows that route (policy.ts:127) and discord.js's REST limiter paces it. If the member has left in between, it's a Discord error, answered with main's missing-permissions text, as main's REST post failure would be. The REST member also has current roles, where main's came from the message. Acceptable.

The docs rewrite (summaries, descriptions, pages, slash descriptions) is user-facing too. It follows `plans/docs-content.md`, as G11 did, and is named in `7d0a155`.

## 5. Bugs fixed: all four verified

- `command remove FAQ` finds `faq`, trying the exact name first.
- The empty `lists list` shows `` `ip!lists add` ``, rendered with the prefix (on slash too; lists add has no slash form).
- `lists add` refuses built-in names through `ctx.docs.commandPath`, which covers old-router names and the framework's text names and aliases. The test uses `about`, a framework command. Framework names are covered.
- Info.tag: values are escaped with `"\\$&"`; `command add a|b` answers `` `ip!a|b` ``.

## 6. Framework additions

**`Feature.textFallback`.** The dispatcher asks it only after `textRegistry().match` fails, so it can't shadow a command or a removed-command notice. It shadows help pages in the same order as main: a custom command named `customcommands` beats the page on both. Fallbacks are asked in feature-list order, and custom commands are the only one. A fallback that throws is reported as `fallback:custom_command`. The user gets main's internal-error or missing-permissions text, with the same Discord-error split as `nr.reportError`.

**`arg.backtick`.** It uses the same regexes as `argumentparser.ts`: ``/^`(.+?)`(.+)$/`` and the multiline `WORD`. `escapeLikeOldRouter` equals `messages.safe`, and the `\]"` quirk stays. On slash it takes the option as typed, untrimmed and with no unsafe check, as main's "full" mode did. The newline quirk is pinned in unit and scenario tests.

**`deleteAfter`.**

- If the delete fails (say a moderator already deleted the reply, 10008), the user gets the missing-permissions text and the error is reported. Main does the same: `m.delete()` threw into `nr.reportError`.
- A restart within the second leaves the reply in place, as on main (an in-memory timer).
- Interaction replies refuse it.
- Fixed here: split replies (above).

**`typing`, `deleteMessages`, `commandPath`.** `src/bot/framework/context.ts`, `runtime.ts` and `testing.ts` have no diff against main, so the merges left G8's and G11's versions with no duplicates. Text `defer` shows typing, as G8's does.

## 7. Out-of-scope edits: minimal and correct

- `src/dispatcher.ts`: one block calling `runTextFallback` before `unknownCommandHandler`, and the moved import.
- `paneleditor.ts`: `displayPanel`'s `info` is narrowed to `Pick<Info, "guild">` plus `message.member`. Type-only; the other callers still pass an `Info`.
- `sendPanel.ts`: a thin adapter. It uses discord.js `client` for the guild, the member and `rest.post`, as main's path did, and keeps the "no longer exists" and "Error displaying a panel" texts (pinned). It throws outside a guild, which can't happen because the fallback returns `undefined` there. G3 replaces it.
- `tests/unit/framework/fwharness.ts`: records typing and deletes, and adds a `fallback()` helper with a shared message object. Additive.

## 8. Checks

Run at `e0be95d`, and again after the fix at `de4e703`:

- `npm test`, SQLite: 769 passed, 1 skipped at `e0be95d`; 770 passed, 1 skipped at `de4e703` (the new unit test).
- `npm test`, Postgres 16 (`INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`): 770 passed (at `e0be95d`).
- `npm run lint`, `npm run knip`, `npm run format:check`: clean.
- `npm run website:build`: OK; links OK (248 pages).

## Follow-ups (not blocking)

- `command add` and `lists add` check `ctx.docs.commandPath`, which skips framework commands with `docs: { page: … }`. Today none of those have a text name (autodelete's are `text: false`), so it is equivalent to main's `framework.textCommand`. A future text command without its own page would slip through, though. Checking `framework.textCommand(name)` as well, or making `commandPath` cover every text name, would close that.
- `Info.tag`'s `$1` bug remains in `src/Info.ts:634` for its 16 other users, in other groups' commands. D1 deletes `Info.ts`; until then, those replies show `$1` for `\ { | }` in values.
- The framework's arg errors put a zero-width space in "here" ("I need a name he​re"), from the old router's escaping. This is on main, not G4's, but visible when copied.
- The report's follow-ups stand: the backtick newline quirk (shared with G6), `lists edit` turning a text command into a list, and the sendPanel role checks (G3).
