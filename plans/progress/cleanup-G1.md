# G1: autodelete text commands and /autopublish on the framework

_Branch `claude/cleanup-G1`. `plans/framework.md` §3.3, row G1: the text `autodelete …` commands onto B2.1's feature, `/autopublish`, the restrict/bypass stubs, the autodelete message handler. Known bug 20 checked gone for these commands; two pause bugs from the F1 review fixed._

## What moved

| commit                                                   | what                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tests: pin the text autodelete commands and /autopublish | `tests/scenarios/autodelete-text.test.ts` (new): every text reply, argument error, permission (Manage Channels + Manage Server or the role; add's bot check in the channel the command is typed in), the stored rules, KNOWN BUG 20. `tests/scenarios/autopublish.test.ts` (new): the `/autopublish` tests from `slash-commands.test.ts`, plus its payload, stored rule, limit, permission wording and order |
| Tests: pin two autodelete pause bugs                     | `tests/unit/autodelete-pause.test.ts`, `tests/unit/autodelete-storage.test.ts` (real SQLite, or Postgres with `TEST_PG_URL`)                                                                                                                                                                                                                                                                                 |
| Fix ×2                                                   | the pause window and the lost update (below)                                                                                                                                                                                                                                                                                                                                                                 |
| Framework: arg.tagged; refine's page (two commits)       | below                                                                                                                                                                                                                                                                                                                                                                                                        |
| Move printrule into the autodelete feature               | `src/bot/features/autodelete/rules.ts`                                                                                                                                                                                                                                                                                                                                                                       |
| Text autodelete add, list and remove onto the feature    | list and remove get text forms (`text.requires` = today's text permissions); add's text syntax (`autodelete add 10s channel #general`) is one `slash: false` command with an `arg.tagged` kind of rule. Replies, counters and permissions as before                                                                                                                                                          |
| /autopublish onto the autodelete feature                 | `src/bot/features/autodelete/autopublish.ts`; libfancy's `autopublish/add.ts` and its `fancyuser.ts` group deleted                                                                                                                                                                                                                                                                                           |
| autodelete restrict and bypass: removed, with notices    | `removed.ts`, using G8's `removed()` (exported from `src/bot/features/channels/removed.ts`)                                                                                                                                                                                                                                                                                                                  |
| Fix: two rules added at once can't pass the limit        | `storage.addRule` checks inside the write's transaction                                                                                                                                                                                                                                                                                                                                                      |
| Move the handler and pause logic into the feature        | `src/events/autodelete.ts` → `features/autodelete/handler.ts`, `src/autodeletePause.ts` → `features/autodelete/pause.ts` (pure moves)                                                                                                                                                                                                                                                                        |
| Autodelete handler: no imports of the bot                | it takes `AutodeleteDeps` (`GuildLookup`, a crosspost call) from `index.ts`; discord-api-types flags; the empty `// TODO` branches for counting/autoreact gone                                                                                                                                                                                                                                               |
| Docs                                                     | the guide and five kind pages as `docsPages` (`docs.ts`), full entries for add/list/remove, a page for `/autopublish add`; `src/commands/autodeleteText.ts` deleted                                                                                                                                                                                                                                          |
| /autopublish add: no space before the period             | reply texts                                                                                                                                                                                                                                                                                                                                                                                                  |

The feature is now `src/bot/features/autodelete/` (1,035 lines with docs text) and replaces `src/commands/autodeleteText.ts` (332), `src/events/autodelete.ts`, `src/autodeletePause.ts` and libfancy's autopublish (127). No old-router or libfancy registration of autodelete/autopublish is left; there were no SCM table entries.

## Decision: the text and slash forms keep their different permissions

Pinned with `text.requires`, then kept:

- slash add: Manage Server (or the role) and Manage Messages; the bot needs Manage Messages in the rule's channel (channel/textonly) or in the server (prefix/role/user). list/remove: Manage Server (or the role).
- text add: Manage Channels and Manage Server (or the role); the bot needs Manage Messages **in the channel the command is typed in**. list/remove: also Manage Channels.

Why kept: unifying means the text add checks the bot in the rule's channel or server-wide depending on the kind word, which `requires` can't express for a `tagged` argument (`bot.in` names a channel argument). Doing it by hand in `run` would duplicate `requires.ts`. The docs say both (the "Who can use it" lists). If the owner wants one set, the framework needs `bot.in` to accept a tagged argument's channel (or a per-kind requirement); then it is a one-commit pinned change.

## Behaviour changes (each in its commit, tests changed only for these)

1. **Text add's argument errors** show `autodelete add`'s usage and help link for every kind (were the kind's page, e.g. `/help/autodelete/add/channel`); the message is unchanged.
2. **Known bug 20**: `autodelete add 2 days 3 channel #x` is an argument error (`Expected prefix | user | channel | role | textonly, got 3`) instead of a 2-day rule.
3. **Text remove** reads the number at the start of the word, as slash does (`1abc` is rule 1).
4. **list/remove help summaries** are their slash descriptions; `{Command|autodelete list}` renders `/autodelete list` in `/help`.
5. **/autopublish** (as B2.1 for /autodelete): the framework's permission wording; a non-announcement channel is an argument error (Discord's picker only offers announcement channels); no `"flags": 0`; a refusal doesn't create the settings row.
6. **restrict/bypass**: the removed-command notice instead of "Not implemented yet".
7. **/autopublish texts**: "automatically published." (no space), "autodelete limit" (was "autoact").
8. **Docs**: the new pages and descriptions (help, registration and boot snapshots); `/autopublish`'s option description (one re-post on deploy). `/help/autodelete/add/counting` and the restrict/bypass pages are gone. The registration body also differs in two ways the review named: `/autopublish` comes later in the bulk PUT (it registers with the framework's commands now), and its `add` subcommand no longer carries libfancy's `"default_member_permissions": null` (not a subcommand field; Discord ignores it). Neither changes what users see.

## Bugs fixed

- **Known bug 20** for the text autodelete commands: checked, by the renamed test (the framework's duration parsing). `argumentparser.ts` still has it for the old text `remindme` (G10).
- **Pause window** (F1 review, `pause.ts`): the denial entry was forgotten before `setAutodeletePaused` was awaited, so a match in that window queued a delete that failed with 403. The entry now stays, marked as pausing, until the permission is back; matches are skipped meanwhile; a failed write forgets it.
- **Lost update** (F1 review, `Database.setAutodeletePaused`): add, remove and pause each read the JSON from the cache, changed it and wrote it whole. They now go through `Database.updateAutodelete`: one transaction that reads the row (`FOR UPDATE` on Postgres; SQLite's single connection serializes), changes, writes, then updates the cache. Tested on both databases.
- **Limit race** (found here): two adds at once could both pass a limit with one place left; the check is now inside the same transaction.

## Framework changes (additive, own commits, unit-tested, `plans/framework.md` §2.4)

- `arg.tagged({ description, kinds })`: a keyword (any case, `oneOf`'s errors) then the argument it selects; value `{ tag, value }`; text only (`command()` refuses it without `slash: false`).
- `arg.refine`'s `page`: the docs page of every text error of the refined argument (the inner one's included).
- `GuildLookup` exported from the framework index (for code that runs outside a ctx).

## Files outside G1's scope

- `src/bot/features/channels/removed.ts` (G8, merged): `removed()` exported (one word).
- `src/Database.ts`: `updateAutodelete`; add/remove/setPaused on it.
- `index.ts`: the handler's import path and its deps.
- `src/fancy/fancyuser.ts`: the autopublish group removed.
- `src/commands/channelmanagement.ts`: the `autodeleteText` import and `printrule` re-export removed.
- Comments naming the moved files: `src/metrics.ts`, `src/fancy/lib/report_error.ts`.
- Tests: `slash-commands.test.ts` (the /autopublish block moved out), `misc.test.ts` (its copy of the restrict/bypass stub test dropped), `tests/unit/framework/wire-snapshot.test.ts` (no mock of the old module; a value for tagged arguments).

## Follow-ups found

- **The handler is still its own MESSAGE_CREATE listener**, as B3 decided, not a framework message hook. Making it one needs hooks with a ctx (guild state, a crosspost facade call), and its deletes are legacy `delete_message` timed events that pinning and pausing cancel by search/channel; moving those to a feature timed event changes stored rows. Owner: a framework/timers follow-up, or D1/D2.
- **Slash-only commands in text help**: `{Command|…}`/`{CmdSummary|…}` of a slash-only command (e.g. `autopublish add`) render as `ip!autopublish add` in text help, and a text-only command with a slash group of the same name (`autodelete add`) renders with the prefix in `/help`. A DG/docs fix, framework or DOC2.
- **Permissions**: see the decision above, if the owner wants one set.
- `src/bot/features/autodelete/storage.ts` and `handler.ts` still import `Database` and `TimedEventsAt2` directly (as B2.1's storage did); D1/Phase 7 moves them behind the storage layer.
- The `counting` and `autoreact` rule types stay in `Database.ts`'s types (no command creates them; printrule says "Other rule" for autoreact). Removing them is a type-only change for D1.
- The removed notice's "Join the support server to complain…" line reads oddly for commands that never worked; it's G8's shared text.

## Checks

- `npm test` (SQLite) on every commit; final: 758 passed, 1 skipped.
- `npm run lint`, `npm run knip`, `npm run format:check`: clean on every commit.
- Postgres 16 (`TEST_PG_URL`, local server, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1` as CI): the storage unit test on both databases at the fix; the full suite at the end: 759 passed (the SQLite-only skip runs there).
- `npm run docs:gen`: generates the new pages (226 pages).
- Merged `main` twice (G8, then G11); conflicts in `args.ts`, `framework.md`, the framework index, `fancyuser.ts` and two snapshots, resolved keeping both sides.
