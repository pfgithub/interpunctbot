# Review: G1 (text autodelete, /autopublish, restrict/bypass removed)

_Independent review of `claude/cleanup-G1` at `c157c9d` (main merged in), against `origin/main`. Fixes are on `claude/cleanup-G1-review`, in their own commits._

## Verdict: BETTER

332 lines of old-router code, 127 of libfancy and two loose files become one feature folder on the framework. Two real races are fixed and tested on both databases. Every user-facing difference I found is named in the report, or is one of the three I fixed or named below. No must-fix items in the code. Three small fixes were needed in comments, a fixture and the report; they are on the review branch.

## Must-fix (done on the review branch)

1. `471928e`: `nix/tests/monitoring-fixtures/bot.prom` still had the metric HELP text naming `src/autodeletePause.ts`. `metrics.ts` changed, the fixture didn't (B2.2 updated it in the same situation).
2. `33583ff`: `src/bot/features/autodelete/index.ts` said "the handler that applies them is still the old code's". It's `handler.ts` in the feature now.
3. `f2f7038`: two registration-body differences weren't named; now they are, in the report (item 8, see §1).

## 1. Parity

**Registration body** (`registration-order` and `boot` snapshots, main vs the branch). The differences:

- `/autopublish add` and its `channel` option have new descriptions (named, 8).
- `/autopublish` moves later in the bulk PUT array. **Not named before.** It registers with the framework's commands now. Order means nothing to Discord.
- The `add` subcommand loses libfancy's `"default_member_permissions": null`. **Not named before.** It isn't a subcommand field. The descriptions cause a re-post anyway.
- `/autodelete`'s body is unchanged.

**Permissions** (checked in the code and the pins). They match main exactly on both surfaces.

- Slash add: `inTheChannel`/`inTheServer` are untouched.
- Slash list/remove: `manageBot` is untouched.
- Text: `textRequires` = Manage Channels plus Manage Server or the role.
    - Text add also needs the bot's Manage Messages **in the channel the command is typed in** (pinned: "not the rule's").
    - Text list/remove have no bot check (pinned).
- /autopublish: Manage Server or the role, then Manage Messages; the bot needs Manage Messages in the channel (pinned). The order is the same, and permissions are checked before the channel type (pinned).

**Outputs:**

- Text replies, limit message, list (with the escaped server prefix) and remove: byte-identical in the pins.
- The changes in the arg error wording ("I need a length of time here…", "More info: - Times…") came in with the G11 merge (`718f496`). On main, the old router shows that wording too. G1 changed only the usage line and help link (named, 1).
- I ran the text commands in a DM on main and on the branch (scratch test). list/remove/add are identical ("This command cannot be used in a PM"). restrict/bypass now give the removed notice instead of the PM error (part of 6).

**Handler and pause logic:**

- `handler.ts` is the moved `src/events/autodelete.ts`. It takes `AutodeleteDeps` instead of importing the bot.
- The empty `// TODO` counting/autoreact branches matched nothing before and match nothing now.
- The scenario tests (`autodelete*`, `autopublish`) pass unchanged.

## 2. restrict and bypass

- Both always answered "Not implemented yet" and stored nothing.
- The only data they could ever have related to is `rule.apply_roles` (`include_only`/`exclude`). `handler.ts` still honours it, so any stored value from an older version keeps working.
- Notices: the names were `autodelete restrict` and `autodelete bypass`, with no aliases and no slash forms. Both have notices that say what to use instead, as CLAUDE.md asks.
- The `\t` before the newline and the "complain" line come from G8's shared `removed()`; the worker noted this.
- Docs paths `/help/removed/autodelete restrict` (with a space) follow the existing `settings listroles` pattern. The website renders them as `autodelete-restrict`.

## 3. Concurrency and data

- **Postgres:** `updateAutodelete` runs SELECT … FOR UPDATE on one row, then a synchronous `change`, then UPDATE, inside `knex.transaction`.
    - It never holds the lock across REST: `cancelDeletesInChannel` and crossposts run after the write returns.
    - It can't deadlock: each transaction locks one row, and nothing inside it uses `globalKnex` instead of `trx`.
    - It holds one pool connection (pool max 5) for two short queries.
- **SQLite:** knex's SQLite compiler turns `forUpdate` into an empty string, silently. Safety comes from knex's SQLite pool (one connection), which serializes transactions in a process. That's correct for tests and dev, where there is one process per file. Two processes on one SQLite file could hit SQLITE_BUSY on a deferred BEGIN, but that isn't a supported setup.
- **Two bot processes:** a guild's messages and interactions arrive on its shard, so one process owns its cache.
    - The write now reads the row, not the cache. So a stale cache can't overwrite another process's change (main's `_setJson` read-modify-write could).
    - The handler still reads the per-process cache, which nothing sweeps. That's the same as main.
- **Limit check:** the count is inside the transaction, so it's race-free (tested on both databases). The limit is read outside, but it's a separate column that only the owner changes.
- **Pause fix:** an entry marked `pausing` stays in memory until a match where the bot can delete again (`forget`), or until the 10,000-entry flush. Its timer is cleared, so the cost is one map entry per (rule, channel). That isn't stuck in any way that matters: the pause is stored too, so the skip is intended until the permission is back.
    - After a restart the map is empty and the stored `paused_channels` does the skipping.
    - A failed write forgets the entry.
    - If the write returns false (the rule was removed meanwhile), the marked entry is harmless.
- **Nits, not must-fix:**
    - `updateAutodelete<R>(change: (field) => R)` accepts an async `change` without complaint; the JSON would be written before the change ran. A `R extends Promise<unknown> ? never : R` guard would catch it.
    - If the guild's row is deleted between `getOrLoadData` and the transaction, the update writes 0 rows and still returns an id. If the cache entry was deleted (`deleteAllData`), `cache.get(...)!` throws after commit. `_set` has the same pattern.

## 4. Pin first

- `612873b` and `c5ec08b` change only tests, on top of main `ba4847f`. I ran their five test files at `c5ec08b` (the old code): 54 passed.
- Every later change to expected output is in a commit that names it, or is a KNOWN BUG flip (the pause window, the lost update, known bug 20). The rest came from main merges.
- `slash-commands.test.ts`: the four `/autopublish` tests move to `autopublish.test.ts` unchanged, plus new pins.
- `misc.test.ts`: the dropped test is the same restrict/bypass "Not implemented yet" check as `autodelete-text.test.ts`'s (same inputs, another channel). It's a duplicate.
- `wire-snapshot.test.ts`: the `printrule` mock is gone because the module no longer starts the bot. The real `printrule` now shows in `wire.json`, and `tagged` gets a test value. The truncated descriptions with markup in `wire.json` are that test's own rendering. The real registration (`boot` snapshot) is plain text.
- Process nit: the limit race (`092975a`) has its test in the same commit as the fix, not in an earlier KNOWN BUG commit.

## 5. Named changes under the owner's rule

- **1 (add's help link):** a small docs step back. The error now links `/help/autodelete/add` instead of `/help/autodelete/add/channel`, and its usage line is the general one. The kind pages still exist and the add page links each of them, so it's one more click. Acceptable. If the owner wants the kind's page, `tagged` could take an optional `page` per kind, as `refine` now does.
- **2 (known bug 20):** a bug fix, pinned first.
- **3 ("1abc" is rule 1):** not a bug fix. It comes from sharing slash's parser. The risk is low: a word that doesn't start with a digit is still an error. **Owner's call.** Keeping today's text behaviour would need a text-only parse.
- **4, 7, 8 (wording and docs):** fine.
    - "autoact" → "autodelete" fixes a wrong word.
    - The "permission overrides" → "overwrites" change follows `plans/docs-style.md:17`, which asks for "overwrite". (Discord's own UI says "permission overrides"; that's a style-guide question, not G1's.)
- **5 (/autopublish):** acceptable, with B2.1's /autodelete as the precedent.
    - The framework permission wording also fixes main's `<@&>` when no manager role is set.
    - The non-announcement-channel error can't happen from Discord's picker. Its text, `error in argument [this kind of channel can't be used here]: this kind of channel can't be used here`, says the same thing twice. That's the framework's libfancy-style format and is worth a framework follow-up, not a G1 fix.
- **6 (removed notices):** as CLAUDE.md asks.

## 6. Framework additions

- **`arg.tagged`:** about 40 lines, typed, unit-tested, and refused on slash. It's a general keyword-dispatch primitive, but it has one user today. Doing it inside the feature would mean re-implementing `oneOf`'s errors and each kind's text parsing, so the framework is the right place.
- **`refine`'s `page`:** small and documented. It replaces the inner argument's error with `invalid` (losing the inner message) only when `page` is set, which is intended.
- **`GuildLookup` export:** a type-only export for code outside a ctx. Fine.
- **Conflicts with other branches** (`git merge-tree` against each one; not reconciled):
    - **G4:** `plans/framework.md` and `registration-order` snapshot conflict. `args.ts`, framework `index.ts`, `args.test.ts`, `index.ts` and `boot` snapshot auto-merge.
    - **G10:** `plans/framework.md`, `src/fancy/fancyuser.ts` (both remove a libfancy group) and the `registration-order` snapshot conflict. `args.ts` and framework `index.ts` auto-merge.
    - **G5:** the `registration-order` snapshot conflicts. `args.ts`, framework `index.ts`, `index.ts`, `metrics.ts` and `wire-snapshot.test.ts` auto-merge.
    - **G9:**
        - Conflicts in `args.ts` (`refine`: G9 adds `if (inner.resolve) throw …` where G1 adds `page`; keep both), framework `index.ts` (`GuildLookup` vs `FetchedMessage` exports; keep both), `index.ts`, `channelmanagement.ts`, `plans/framework.md` and the `registration-order` snapshot.
        - Semantic: G9's `resolve` (async resolution after parsing) isn't forwarded by `tagged`, so a resolving kind inside `tagged` would skip its resolution silently. None of G1's kinds resolve. Whoever merges second should make `tagged` refuse (or forward) a kind with `resolve`, as G9's `refine` does.
    - **B2.3:** the `registration-order` snapshot conflicts. `command.ts`, framework `index.ts`, `fancyuser.ts`, `misc.test.ts` and `wire-snapshot.test.ts` auto-merge.

## 7. Edits outside G1's scope

All are minimal:

- `channels/removed.ts`: one `export`.
- `Database.ts`: `updateAutodelete`, with add/remove/pause on it, plus a comment path.
- `index.ts`: the import path and the deps object.
- `fancyuser.ts`: the group is removed.
- `channelmanagement.ts`: an import and a re-export are removed.
- `metrics.ts` and `report_error.ts`: comment paths.

## 8. Checks (review branch head, and `c157c9d`)

- `npm test`, SQLite: 758 passed, 1 skipped.
- `npm test`, Postgres 16 (`TEST_PG_URL`, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`): 759 passed.
- `npm run lint`, `npm run knip` and `npm run format:check`: clean.
- `npm run website:build`: OK (249 pages; links OK).
- Pins at `c5ec08b` on the old code: 5 files, 54 tests passed.
