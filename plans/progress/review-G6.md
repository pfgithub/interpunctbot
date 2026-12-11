# Review: G6 (quickrank, rank, rank reactions)

_Independent review of `claude/cleanup-G6` at `b3a832a5`, against `origin/main`, including G3's `69f77688`. Fixes are on `claude/cleanup-G6-review`, which is based on `b3a832a5`._

## Verdict: BETTER, after one must-fix (fixed here)

The port is much easier to follow than `role.ts` plus `quickrankReactions.ts`. There's one grant path (`grant.ts`), and the permission checks are the framework's. Reaction ranking runs on `ctx.collect`, not `createTimer` with a discord.js collector, and `quickrank add provides` declares real arguments. The tests went from 17 to more than 100 quickrank scenarios, with forged-id cases for every input. The reaction path had one regression; it's fixed on this branch.

## Must-fix

1. **Two rank emojis added at once started two rankings, and the member lost a role that was announced (fixed: `7538076`).** `onRankReaction` checked the `waiting` key at the top but added it only after two awaits (the settings, then the message's author). When a ranker added a second rank emoji before the bot's ✅ appeared, both reactions passed the check and each started a collector. On ✅, both ran `giveRoles`. Each fetched the member before either PATCH, so the second PATCH sent `[SUB-15]` without the `SUB-10` the first had just given. The channel got two announcements, and one of them claimed a role the member no longer had. On main, `ignoreReactionsOnFrom` was set before the first await, so this gave one ranking.
    - The fix takes the key before the first await and releases it on every early return.
    - Pinned first: `two rank emojis at once start one ranking` passes on main's code (checked on `2f3c9454`), failed on `b3a832a5`, and passes after the fix (5 of 5 runs).
    - `10d3f2b` also pins the path the suite didn't cover: a second rank emoji added while the ✅ waits joins the same ranking.

## 1. Parity

**Registration body.** I captured the POSTed `/rank` and `/quickrank` bodies on main and on the branch with a throwaway test and diffed them.

- Option names, types, `required` and order are identical.
- Every description changed. These are the docs texts from `plans/docs-content.md` (named, item 13).
- **Not named by the worker:** main sent `"default_member_permissions": null` on 8 subcommand and group options. The branch doesn't. Discord only reads that field on top-level commands, so dropping it changes nothing. It's part of the one re-post on deploy.

**Outputs.** Every expected-output change after the pins maps to a named item:

- the docs texts (13);
- the PATCH without @everyone (7);
- `allowed_mentions` written out in full, with the same pings (11);
- the DM refusal text (9);
- the `add provides` usage error (9);
- `/quickrank add provides` working (5);
- `/rank` (4);
- uncached members (12);
- bug 11.

The text `rank` reply keeps the "@ranker, " prefix.

**Permissions and errors.** The check order is kept for `rank` (deleted, then runner, then bot, per role), for reactions (only roles the member doesn't have) and for `add provides` (runner on role2, then bot on role1 and role2). `quickrank list` uses `denial(ctx, manageBot)`, which has the same words as the old `theirPerm.manageBot` (pinned).

**Rank reactions on old messages.** These are pinned: author messages, the bot's header in a ticket, the quickrank role, provides, deleted roles, roles above the ranker or the bot, a member who left, and other servers' emojis and members.

## 2. Role grants

I tried to break them:

- **Forged ids.** Role arguments resolve only this server's roles. A user of another server isn't a member, so nothing is PATCHed. Another server's emoji isn't in this server's settings, and a ticket topic naming a non-member is answered "not found".
- **The Rank button and menu.** Their custom_ids carry nothing. Each press:
    - re-derives the member from `ticketOwner` (the channel must be in this server's ticket category);
    - re-checks the presser (Manage Roles from their interaction roles, or the quickrank role);
    - accepts only picked values among the ranks offered to that presser now;
    - checks every role given, provided ones included, for presser and bot.

    Outside a ticket, it ranks nobody. All of this is tested.

**canManageRole** matches main's `memberCanManageRole` exactly:

- Manage Roles comes from guild permissions, and the owner and Administrator get ALL.
- Position uses discord.js's `comparePositions`: on a tie, the lower id is higher.
- A role that isn't in the guild is refused.
- Unknown guild state lets the bot try (Discord decides) and refuses the runner.

It is looser than Discord in two places, both on main too:

- A member may give their own highest role. Discord requires the role to be strictly below the highest.
- Administrator may give roles above their highest role. Only the owner skips the role order.

A runner can therefore have the bot give a role they couldn't give by hand. This isn't new, so I didn't fix it. I renamed the two unit tests `KNOWN BUG:` (`aab1d05`). It's shared with G3's button roles, so the fix belongs to whichever of G3 or G6 merges second, or to its own task.

**Not refused, on main either:**

- **Managed roles:** Discord refuses them, and the PATCH error becomes an internal error.
- **@everyone as a rank role:** its id goes into the PATCH.

Both are follow-ups, not regressions.

**setMemberRoles (read-modify-write).** On main, discord.js's `roles.add([...])` PATCHed the whole list from its member cache too. The branch fetches the member over REST right before the PATCH, so the window against other processes is the same or smaller. Inside the bot it was worse, because of the must-fix above, which is now fixed. G3 adds `ctx.discord.addRole`/`removeRole` (`PUT …/roles/:role`). Once both are merged, quickrank should give roles one PUT at a time, which removes the race entirely (the worker's follow-up).

## 3. Named behaviour changes

- **/rank answers publicly with the announcement.** Acceptable, though it's visible. Main's answer came from the old slash bridge: an ephemeral ✓, then a separate channel message prefixed "@ranker, ". That message needed Send Messages in the channel, so in a channel where the bot can't post, /rank gave the roles and announced nothing.
    - Every framework port replaced this two-part answer: G5 named it ("it was ✓ plus a channel message"), and review-G9 accepted it as "the framework's way". Restoring it here would make /rank the only framework command that answers that way.
    - The pings are the same: the ranker and the member, never roles.
    - The orchestrator may overrule. `answerFirst(✓, send)` would restore main's answer in a few lines.
- **The bot's own message outside a ticket is ignored.** A fix: main gave the rank roles to the bot itself. Pinned on the old code, then flipped (`81363fd`).
- **An unconfirmed ranking removes only the bot's own ✅.** A fix the plan calls for ("don't need Manage Messages to clean up"). Main deleted everyone's ✅ and failed without Manage Messages.
- **The bot's Manage Roles is checked server-wide.** A fix: Discord checks role grants server-wide, and the channel check could refuse grants Discord allows.
- **Rank button on new ticket headers.** The plan calls for it ("Buttons over reactions", quickrank row): the ranks the clicker may give, with the reaction checks, going to the ticket's creator. Old headers keep their rank reactions (`on the bot's message in a ticket` test). The header row is Close, Claim and Rank, within Discord's limit of 5.

## 4. Pin first

- The pins pass on main's code. I ran the quickrank and long-timers files at `2f3c9454` (old code plus pins).
    - One pin there fails on every run: `add named … quirk` inlined new role snowflakes. `db92491` redacts them, a test-only fix. So `2f3c9454` isn't green.
- `85b4e5d6` (Rank button) fails `wire-snapshot-features` and `registration-order` (confirmed), until `1d8c922f` and `f7221ec1`. The head passes both.
- Two commits are therefore not green: `2f3c9454` and `85b4e5d6`. This matters only for bisecting.
- `registration-order`'s old-router count changed to `> 0`. Acceptable: 7 old commands are left, and the snapshot still pins their content.
- `misc.test.ts`'s docs-link scan now also reads `docsError`/`docsUsage` calls. It is stronger than before. (Nit: it can't see paths passed through variables, such as `rolesNamed`'s error paths and `roles.ts`'s `REFUSAL_PAGES`. Those pages exist, and scenario tests reach them.)

## 5. Known bugs

| bug | status                                                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 11  | Fixed. `quickrank add time >` is refused before the permission checks, and `>` rules stored before aren't listed. Pinned, then flipped. |
| 12  | Fixed. `quickrank-uncached.test.ts` sweeps the cache every second, and `rank` by id gives the role.                                     |
| 8   | Closed. `src/lib/timer.ts` and its test are deleted, and nothing imports `createTimer`.                                                 |
| 19  | Already resolved by G11. The fuzzy pins show only "More than one role matches that."                                                    |

## 6. Framework additions

All are general, exported from `framework/index.ts` and unit-tested:

- `canManageRole`/`manageRoleError`: `roles.test.ts`;
- `setMemberRoles`, `unreact`: the facade and the `testCtx` fakes, with scenario coverage;
- `displayName` on guild interactions: `interactions.test.ts`;
- `ReactionCtx` (`channelId`, `collect`): `dispatch.test.ts` and the scenarios;
- `oneOf({ noSpace })`, `arg.before`: `args.test.ts`;
- `denial`: `requires.test.ts`.

Nit: `arg.before` splits at the first separator, so a first role whose name contains `->` can't be given by name. Main's `split("->")` refused it too.

**Overlaps and conflicts with G3 (`e918812`).** `git merge-tree` conflicts in four files: `framework/index.ts` (export lines), `requires.ts` (both add a function after `checkRequires`), `tests/unit/framework/requires.test.ts` and `plans/framework.md`. All are textual and easy to resolve. Two overlaps should be reduced to one API at merge time:

- G6's `denial(ctx, req)` and G3's `hasManageBot(ctx)`;
- G6's `setMemberRoles` and G3's `addRole`/`removeRole`. Prefer `addRole`, as above.

## 7. Out-of-scope edits

All are minimal:

- `tickets/controls.ts`: `controlsRow` takes extra buttons, with a default of none.
- `tickets/create.ts`: one call to `ticketRankButton`. `ticketButton.ts` imports nothing from tickets, so there's no cycle.
- `Info.ts`, `legacy.ts`, `index.ts`, `SlashCommandManager.ts`: deletions only (`handleReactions`/`legacyHandle`, `legacyReaction`, the `role` import, two table entries).
- `features/unported.ts`: deleted, as its only hook was quickrank's.
- The test edits are named in the report.

## Smaller notes (no action needed for merge)

- `quickrank list`: an emoji of another server, stored before the port, shows as `<:unknown:id>` (main resolved the name from any guild in the process). Discord renders it the same. Not named.
- The worker's follow-ups stand: per-role PUT, the product questions for the UX run, and `/arg/role/multiple-found-fuzzy`.

## Checks

At `b3a832a5`:

- `npm test` on SQLite: 1032 passed, 1 skipped.
- Postgres 16 with `INTERPUNCT_CACHE_SWEEP_S=1`: 1034 passed.

At the review head:

- `npm test` on SQLite: 1036 passed, 1 skipped.
- Postgres, swept the same way: 1038 passed.
- `npm run website:build`: links OK, 250 pages.
- `npm run lint`, `npm run knip` and `npm run format:check`: clean.
