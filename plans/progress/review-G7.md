# Review: G7 (settings and autoban)

_Independent review of `claude/cleanup-G7` at `88c7ca8` against `origin/main`. My fix is on `claude/cleanup-G7-review`._

## Verdict

**BETTER than main**, once the one must-fix below is in (fixed on this branch, `9ad06ce`). About 1000 lines of old-router code, the `/set` slash table entry and the dead message texts are gone. The commands match main except for the named changes. One real bug is fixed, pinned first. The framework gains three small additions, all general and unit-tested.

## Must-fix (fixed here)

1. **Every member join made an extra guild-row query.** `src/events/autoban.ts` read the words through `autobanWords(guildId)`, which makes a new `Database`. `nameScreening2` isn't in `Database`'s process cache, so it loaded the row once for autoban, and then `welcomeOnJoin` loaded it again through `index.ts`'s own instance. On main the two shared one instance. I measured it with `DEBUG=knex:query` on a join to a guild that has autoban words and a welcome message: **main 1 `select * from guilds`, G7 2, after the fix 1.** Fix (`9ad06ce`): `autobanOnJoin` takes the `Database` again and passes it to `autobanWords(guildId, db)`. That parameter is optional; the commands still build their own instance. No output changes.

## 1. Parity

- **Text and slash outputs, permissions, errors, usage errors.** The pins from `3df90d8` cover every subcommand, alias (`prefix`, `set show errors`, `set show unknown command`), `fun enable|disable`, `autoban add|list|clear`, the DM refusals, the manage_bot refusals (Manage Server or the bot manager role) and autoban's permission order. The port commit (`398ab1d`) leaves `settings.test.ts` and `settings-slash.test.ts` untouched. I also checked by reading:
    - The DM refusal comes first in both versions. Main's `manageBot` check refused in DMs before parsing, so `ip!autoban add` with no words in a DM gives the PM error on both.
    - `info.prefix` is the server's stored prefix on main, not the prefix that was typed, so the port's `settings.getPrefix()` gives the same text.
    - `docsError` output matches `Info.docs(path, "error")`, including the `docsURL` space-to-dash rule.
    - Fuzzy role order matches `comparePositionTo`: position descending, then the older id first.
- **Stored data shape.** Main and the branch call the same `Database` setters, so the columns and JSON are the same (`prefix`, `managebotrole` `{role}`, `failedPrecheckMessages`, `unknownCommandMessages`, `funEnabled` `"true"/"false"`, `nameScreening2` list with duplicates kept). The pins read these columns on both databases.
- **`/set` slash payload.** I captured the raw `POST /applications/:app/commands` body for `set` on main and on the branch (a throwaway scenario test, not committed) and diffed them. Only two things differ:
    - Every description: the docs commit `17d5fb5` names this.
    - Each subcommand loses `default_member_permissions: null`: the port commit names this, and `normalizeSCO` drops it.

    Names, types, choices, `required`, option order and the top-level `default_member_permissions: null` are identical. Deploy re-posts `/set` once, for the descriptions.

## 2. Pin-first discipline

Followed. I ran the pin files from `3df90d8`, plus the stats test from `a8e02aa`, against main's code on SQLite. On Postgres I ran them with `ec3b69f`'s column quoting applied. All 49 pass on both, including the `KNOWN BUG` prefix test.

Every later expected-output change is accounted for:

- `3f23acc`: the KNOWN BUG flip.
- `398ab1d`: the `slash-commands` wire format, and the registration snapshot.
- `17d5fb5`: usage lines and summaries from docs-content, for example `ip!set ManageBotRole <@​role>` becomes `ip!set managebotrole <role>`.
- `ec3b69f`: quoting only.

## 3. Named change 2 (empty `allowed_mentions.users`/`roles` and `components`)

- **The exact wire difference**, in the interaction callback `data`:
    - Main sends `allowed_mentions: { parse: [] }` (from the SCM's `withNoPingsDefault`).
    - The branch sends `allowed_mentions: { parse: [], users: [], roles: [] }` plus `components: []`.
- **Pings: no change.** Main already sent an explicit `allowed_mentions` with an empty `parse`, which pings no users or roles. Empty `users`/`roles` arrays add nothing to that. These replies are all `raw()` text with no `mention()`. Text replies go through the framework's `shouldAlert` path, which pings the author just as `Info._tryReply` did.
- **Buttons: no change.** All of these are type 4 (new message) replies, so `components: []` creates a message with no components, as before. Nothing here uses type 7 updates.
- **Where it comes from.** This is the framework's `wireMessage` (`src/bot/framework/message.ts`), which is already on main and isn't changed by G7. B2.2's identical change has the same source. Users see no difference, so this isn't must-fix.

## 4. Autoban member listener

It still runs before welcome: `index.ts` awaits it first, and the pinned test checks ban then message. A throw still stops the welcome (unchanged). It reads the words through `features/autoban/storage.ts`. Performance: see the must-fix. After the fix a join makes one guild-row query, the same as main. When nothing matches there are no extra REST calls, and the ban check uses `guildState` as before. Dropping the no-op `Database.addError` call changes nothing.

## 5. Framework changes

- `arg.oneOf`: one word in any case on text, slash `choices` with their own names, and `/arg/enum/not-found` wording identical to argumentparser.ts. It's general, and its keys come from code, so no user text is used as a key.
- `arg.role({ fuzzy: true })`: opt-in, with the old fuse.js options and order. The refactor of the exact-match branch is behaviour-neutral: one match returns, several give the same error, none and not fuzzy gives not found.
- `docsError`/`ctx.docs`: small, and `testCtx` defaults to no pages.
- Exports: `roleDisplay`, `escapeLikeOldRouter`.

All four are unit-tested (`tests/unit/framework/{args,docs}.test.ts`) and written up in framework.md §2.4 and §2.7.

Nit: `args.ts` is a new direct user of `fuse.js`, which A4 plans to replace (`plans/cleanup.md` A4), so A4 now covers this one too.

## 6. Bug fix and stats

- **Async `Info.prefix` race (`3f23acc`).** The KNOWN BUG passes on main and the flip is named. The fix reads `info.db.getPrefix()`, and the framework always reads the stored prefix. As the report says, other old-router commands that print `info.prefix` before their first database read keep the race.
- **`stats.ts` `configured()`.** By reading the code: the SQL filter leaves out only rows where every column the JS counts is null, an empty string, or `prefix` `ip!`/`""`. A `NULL` prefix makes `NOT IN` null; prefix is `notNull` anyway, and the JS doesn't count it either. JSON `null` and `[]` values are still read and then not counted, which is correct. So the counts can't change. The exact-count test passes on SQLite and Postgres with both the old query (on main) and the new one.

    Nit: the test has no `searchablePastebins` row and no `prefix: ""` row. The filter handles both correctly by inspection.

## 7. Checks

At `88c7ca8`: `npm test` 573/573 on SQLite, and 573/573 on Postgres 16 (`TEST_PG_URL`, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`). After `9ad06ce`: lint, knip and format:check are clean, and `npm test` is 573/573 on SQLite and on Postgres.

## Follow-ups (not blocking)

- No test pins the number of queries per join: the harness can't count the bot process's queries. A query counter in the harness (or a DB-query metric) would let a test hold this.
- The worker's own follow-ups stand: known bug 19 (G6), the `/help/configuration` page (G11), the listener moving to framework member hooks (B3), and the hard-coded `ip!` in `fun enable` (G10/UX).
