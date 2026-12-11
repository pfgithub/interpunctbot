# G6: quickrank on the framework

_Branch `claude/cleanup-G6`. `plans/framework.md` §3.3, row G6: `/rank`, `/quickrank`, text `rank` and `quickrank …`, and rank reactions move to `src/bot/features/quickrank/`, slash and text forms together, with the ticket-header Rank button from modernization.md "Buttons over reactions". Known bugs 11 and 12 fixed, 8 and 19 closed._

## What moved

| commit                                                     | what                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Framework: canManageRole and manageRoleError               | pushed first for G3; G3 merged it and added the member's roles on `ctx.discord.member` (`69f77688`), which this branch merged back (`b8739354`) so both branches carry the same commits                                                                                                                                                                            |
| Tests: pin quickrank and rank before the port              | `tests/scenarios/quickrank.test.ts` 17 → 46 tests (with the later forged-id ones), new `quickrank-slash.test.ts` (every subcommand), `quickrank-uncached.test.ts` (members swept from the cache every second); errors, permissions, stored JSON, the role PATCH and its audit log reason, reaction answers and pings, ticket headers, ids of other servers, quirks |
| Fix: add time > (bug 11); Fix: bot's messages, member left | on the old code, before the port, each with its test flipped                                                                                                                                                                                                                                                                                                       |
| four framework commits                                     | below                                                                                                                                                                                                                                                                                                                                                              |
| rank, quickrank and reaction ranking onto the framework    | `src/bot/features/quickrank/{index,commands,rank,grant,reactions,storage,docs}.ts` replace `src/commands/role.ts`, `src/events/quickrankReactions.ts`, `src/slash/{rank,quickrank}.ts` and `src/bot/features/unported.ts` (the last old reaction hook); docs texts unchanged in this commit                                                                        |
| Quickrank: a Rank button on new ticket headers             | `ticket.ts`, `ticketButton.ts`; `quickrank-ticket.test.ts` (6 tests, forged values)                                                                                                                                                                                                                                                                                |
| Docs                                                       | `plans/docs-content.md`'s G6 entries                                                                                                                                                                                                                                                                                                                               |

Also deleted, as their last user went: `src/lib/timer.ts` (`createTimer`) and its unit test, `Info.handleReactions` with its `legacyHandle`, and `legacyReaction` in `src/legacy.ts`.

### Before and after, for the reviewer

- **One shared grant path** (`grant.ts`): the roles a rank gives with what they provide, the PATCH with the audit log reason, the announcement. `rank`, reaction ranking and the Rank button each keep their own error wording (docs errors for the command, `:x:` messages in the channel for reactions) and check order, as before.
- **Permissions are framework checks**: `requires` for the setup commands; `canManageRole` (`roles.ts`) in place of `permTheyCanManageRole`/`permWeCanManageRole`/`memberCanManageRole`; `denial(ctx, manageBot)` for `quickrank list`, which the quickrank role also allows. No discord.js members, caches or `client.emojis`.
- **Reaction ranking** runs on `ctx.collect` (no `createTimer`, no discord.js `ReactionCollector`, no partial message fetch): the ranker's roles come from the reaction payload, the author from `message_author_id`, the ticket member from G5's `ticketOwner`.
- `quickrank add provides` declares real arguments (`arg.before("->", role)`, then a role) instead of hand-splitting the text and calling the argument parser twice, so the slash form works.
- Sizes: the feature is 1,277 lines with its docs pages (159) and the new ticket button (175); the old files were 1,025 lines plus 56 of `createTimer` and about 60 in Info.ts/legacy.ts. The pins and new tests are most of the test growth.

## Behaviour changes

Each named in its commit; tests changed only there.

1. `quickrank add time >` is refused ("Only < times work: …") and `quickrank list` no longer shows `>` rules stored before (bug 11).
2. Reaction ranking on the bot's own message outside a ticket is ignored (no ✅); it gave the roles to the bot. Inside a ticket it ranks the ticket's member, as before.
3. Reaction ranking when the author has left: the ranker gets "Member @x not found. Are they still on the server?" (the fetch threw; nothing was said, the error was reported).
4. ~~`/rank` answers in public with the announcement~~: reverted after review (`5766f15f`). `/rank` answers as on main, an ephemeral ✓ and then the text form's announcement in the channel (`answerFirst`); the UX run can revisit it.
5. `/quickrank add provides` works (it always answered its usage: the slash bridge handed the handler the option group).
6. `rank` finds members the bot hasn't cached (bug 12); the framework has no member cache, so the port fixes it (the old user argument itself refused them).
7. The role grant PATCH lists the member's roles without @everyone (discord.js added it).
8. An unconfirmed ranking takes back only the bot's own ✅ (Delete Own Reaction), not every ✅ (which needed Manage Messages).
9. `quickrank add provides` without `->`: the framework's usage error (usage line, summary, links) instead of "Usage: quickrank add provides @role1 -> @role2". In a DM: "This command cannot be used in a PM", as every framework command.
10. The bot's Manage Roles is checked server-wide (the setup commands checked it in the channel); Discord itself checks it server-wide.
11. The registration: main sent `"default_member_permissions": null` on the 8 subcommand and group options of `/quickrank`; the framework sends it only on top-level commands. Discord reads it only there, so nothing changes; it is part of the one re-post on deploy (with the descriptions, item 14).
12. Slash answers send `allowed_mentions` in full (`{"parse":[],"users":[],"roles":[]}`), the same pings; `/quickrank list` lost a double space after the empty marker.
13. New: the Rank button on new ticket headers when quickrank has ranks (next to Close/Claim).
14. Docs: new summaries, descriptions, usage, argument descriptions, examples, guide and error pages (`plans/docs-content.md`); replies that are page summaries changed with them (invalid-role, invalid-sub-time, deleted-role, comma-not-allowed). `/rank` and `/quickrank` are re-posted once on deploy (descriptions, and item 11; option names, types and order are unchanged).
15. Not visible in tests: usage results count denials as `denied` and bad arguments as `usage`.

## After review (`plans/progress/review-G6.md`, verdict BETTER after one must-fix)

- Merged `claude/cleanup-G6-review`: the must-fix (two rank emojis added before the ✅ started two rankings, whose two role PATCHes lost a role; `7538076e` takes the waiting key before the first await) and its pins.
- `canManageRole`'s two KNOWN BUGs, each fixed in its own commit that flips its unit test: the role must be strictly below the highest role, so nobody gives their own highest role (`0d41517c`); only the server's owner skips the role order, Administrator doesn't (`0cb9466f`, with `GuildState.ownerId` and a scenario test for rank). Both are stricter than main's `memberCanManageRole` and match Discord; G3's role buttons use the same helper.
- `/rank` answers as on main again (item 4).
- @everyone and managed roles (a bot's own, the Server Booster role) are refused as ranks by every add command (`4038177e` GuildState keeps `managed`, `55968f38` pin, `dab444ac` fix).
- Item 11 names the `default_member_permissions` difference.

## Known bugs

- **11** `quickrank add time >` stored but ignored: refused (`5a98fcc9`). Making `>` work doesn't fit `sub-N`, which says a time was _under_ N minutes.
- **12** `rank` only found cached members: fixed by the port (member fetched with `ctx.discord.member`); `quickrank-uncached.test.ts` runs with the cache swept every second.
- **8** (remainder) `createTimer`'s list: quickrank was its last user; the file and its test are deleted.
- **19** fuzzy role matches with the "exact same name" text: already resolved by G11's rewrite of `/arg/role/multiple-found`; quickrank's fuzzy pins show "More than one role matches that." Nothing left.
- Found and fixed here, pinned first: the bot ranking itself, the silent failure when the author left, `/quickrank add provides` on slash.

## Security

Every id from user text, a custom_id, a select value or a stored row is checked against the guild:

- Role arguments resolve only this server's roles (`a role of another server is not found`); the user of another server isn't a member (`rank: a user of another server`, no PATCH).
- Reaction ranking: the roles come from this server's config only (`another server's rank emoji does nothing here`), each must exist in the guild now, the target is the message's author or the member of this server's ticket (`a ticket whose topic names someone of another server ranks nobody`), and the ranker must have Manage Roles (roles at or below their highest) or the quickrank role; the bot must be able to give each role.
- Rank button and menu (`QUICKRANK_TICKET`, `QUICKRANK_PICK`): the custom_ids carry nothing. Each press re-derives the member from the channel (must be a ticket of this server), re-checks the presser, accepts only picked roles that are among the ranks offered to that presser, then checks every role given (provided ones too) for presser and bot. Tests: a role that isn't a rank, a rank above the presser, a rank providing one above the presser, the button and menu outside a ticket, another server's role in its ticket. None PATCHes a member.

## Framework changes

All additive, unit-tested, each in its own commit; `plans/framework.md` §2.4, §2.5, §2.7, §2.11 updated.

- `canManageRole(ctx, roleId, "runner" | "bot")` → `true | "permission" | "position"`, `manageRoleError(ctx, who, refusal)` (`roles.ts`, shared with G3).
- `ctx.discord.setMemberRoles(guild, user, roles, reason)` and `ctx.discord.unreact(channel, message, emoji)`; `ctx.user.displayName` on guild interactions.
- Reaction hooks get a `ReactionCtx`: the BackgroundCtx plus the reaction's `channelId` and `collect`.
- `arg.oneOf({ noSpace })`, `arg.before(separator, kind, { page })`, `denial(ctx, requires)`.

## Files outside G6's

- `src/bot/features/tickets/controls.ts` (`controlsRow` takes other features' buttons) and `tickets/create.ts` (asks quickrank for its button): G5's, a few lines.
- `src/Info.ts` (`handleReactions` removed), `src/legacy.ts` (`legacyReaction` removed), `index.ts` (the import), `src/SlashCommandManager.ts` (two table entries): D1/D2's files, deletions only.
- `src/bot/features/index.ts` (the feature list), `src/bot/framework/*` (above).
- Tests: `long-timers.test.ts` (the ✅ removal route), `misc.test.ts` (its docs-link scan also reads `docsError`/`docsUsage` calls, which is why it found fewer paths), `registration-order.test.ts` (the old-router command count only checks the dump worked: 7 are left), `unit/framework/wire-snapshot-features.test.ts` (its Database mock answers `getQuickrank`).

## Checks

- At `d15d6a5c` (main has no newer commits): `npm test` 106 files, 1032 passed and 1 skipped (SQLite); Postgres 16 with the cache swept every second (as CI): 1033 passed after the last commit's fix (the first run found the one pin reading the JSON column as text); `npm run lint`, `npm run knip`, `npm run format:check` clean; `npm run website:build` builds, links OK (250 pages).
- Two pushed commits weren't green on their own: the Rank button commit (`85b4e5d6`) failed `wire-snapshot-features` and `registration-order` until the two test commits after it (`1d8c922f`, `f7221ec1`); found by the full run before the docs commit. Every other commit passed lint, typecheck, knip, format and the quickrank tests; the full suite ran after the pins, the port, the button and the docs.
- After review, with `claude/cleanup-G6-review` and main merged, at the commit that adds this line: `npm test` 106 files, 1038 passed and 1 skipped (SQLite); Postgres 16 with the cache swept every second: 1040 passed; lint, knip, format:check clean; `npm run website:build` OK (links OK, 250 pages).

## Follow-ups

- `quickrank list`: a role with only provides lists "_Empty list oops_" as its ways to give it (messages.ts's empty list text, kept); only the last name and time per role are shown (audit). Owner: UX run.
- No way to remove one name, emoji, time or provides link, or to unset the quickrank role; `quickrank remove role` leaves provides that point to the role; the jokey replies ("already provides :x: bad.", "not ok:( not gone …") stay. Owner: UX run (product).
- The text `rank` reply mentions the ranker before the announcement ("@owner, @member, You were given …"), as before. Owner: UX run.
- Giving roles is read-modify-write (one PATCH of all the member's roles, as discord.js did): a role change between the fetch and the PATCH is lost. `PUT /guilds/:g/members/:u/roles/:r` per role would avoid it at one request per role. Owner: a later quickrank change.
- `/arg/role/multiple-found-fuzzy` is still unused (same text as `/arg/role/multiple-found`). Owner: DOC2 or D1.
- The backtick newline quirk (`` `two\nlines` `` stores the name `` `two ``) is pinned, unchanged, shared with G4's lists. Owner: owner's UX run, one decision for both.
- Headers of tickets opened before the port have no Rank button; their rank reactions keep working.
- Ranks stored before `dab444ac` with @everyone or a managed role still fail when given (an internal error, as on main); `quickrank remove role` clears them. Giving could skip or name them instead. Owner: a later quickrank change.
- G3's `ctx.discord.addRole`/`removeRole` (one PUT/DELETE per role) overlap `setMemberRoles`; whichever of G3/G6 merges second moves quickrank onto `addRole` (no read-modify-write) and drops `setMemberRoles`. Likewise G6's `denial` and G3's `hasManageBot`.
