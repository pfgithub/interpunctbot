# G10: fun on the framework

_Branch `claude/cleanup-G10`. Port group G10 of `plans/framework.md` §3.3: every fun command not in `/play`, text and slash forms together, with the two remindmes as one command. Known bugs 8 and 13 fixed, plus two found while pinning._

## What moved

| from                                                                                                                                                                                                  | to                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `src/commands/fun/simple.ts` (ping, pong, needle, bubblewrap, award, botdev, notdev, load, time, color, play, accept all, tiny, small, vdb, inspirobot, cube, snek; the /help/fun and tutorial pages) | `src/bot/features/fun/simple.ts`, `pages.ts`                              |
| `src/commands/fun/members.ts` (members, userinfo, stats)                                                                                                                                              | `src/bot/features/fun/info.ts`                                            |
| `src/commands/fun/minesweeper.ts`                                                                                                                                                                     | `src/bot/features/fun/minesweeper.ts`                                     |
| `src/commands/fun/eval.ts` (the fake eval)                                                                                                                                                            | `src/bot/features/fun/eval.ts`                                            |
| `src/commands/fun/remindme.ts` (text, with ~70 lines of a commented-out `timer`) and `src/fancy/user/commands/remindme.ts` (libfancy /remindme)                                                       | `src/bot/features/fun/remindme.ts`: one command and its timed event       |
| `src/slash/ping.ts` (the slash table's /ping, routed to the text command)                                                                                                                             | the framework's /ping from the same command                               |
| `src/messages/fun.ts`: `ping`, `command_not_found`, `minesweeper_usage` (the first two unused)                                                                                                        | removed; `fun_disabled` stays (the old router's fun check)                |
| reminders stored as `{ kind: "send_pm", user_id, message }`, run by `event_eval.ts` with discord.js                                                                                                   | the feature's timed event `send_pm`; a migration rewrites the stored rows |

- `vote`, `vote2` and spyfall were deleted before this task (owner); nothing of theirs is here.
- 1,324 lines in the feature replace 988 (the old files, libfancy's remindme and the slash entry). Most of the growth is docs text (every command has its docs-content entry) and the minesweeper generator, which moved as it was apart from types and the bug fix.
- Stored data: the only stored data is reminders. `migrations/20261211150000_reminders_feature_events.js` rewrites old rows as `{ kind: "feature", event: "send_pm", guild, data: { user_id, message } }` (down: back), reading only rows whose event mentions send_pm, a page at a time; a unit test runs it on SQLite and on Postgres. After it, `event_eval.ts` has no reminder path and no discord.js DM, and the scheduler's reminder-only late note is the feature's (from the due time the framework now passes). The metrics label stays `send_pm`.
- Slash registrations: /ping and /remindme compare equal to today's except their descriptions and /remindme's option descriptions (the docs commit): one re-post on deploy. No custom_ids are involved.

## Commits

1. **Tests: pin the fun commands** (`fun-pins.test.ts`, load in `long-timers.test.ts`): every G10 text command with fun off and in DMs, argument errors, words after a command that takes none, what each raw send may ping, award's padding, escaping in tiny/small/color, vdb's answers, needle's and bubblewrap's shape, minesweeper on fixed boards (0% and 100% mines are deterministic), eval's inputs and its `message.reply` path (`...30 more`, the key count of discord.js's Message, pinned exactly), text remindme's confirmation and DM, the help pages. The fake Discord now sends a member's nickname (it always sent null).
2. **Known bug 8** pinned (a unit test counts the `clearTimeout`s per reset: 2, 4, 6, 8), then fixed.
3. **Framework additions** (below), each its own commit with unit tests.
4. **Fun onto the framework** (one commit), then **the reminders migration**, then **the docs pages on the feature** (after G11's `docsPages` landed).
5. **Fixes:** bug 13, minesweeper one square high or wide, `fun enable`'s prefix; each pinned `KNOWN BUG` first, flipped in its fix.
6. **Docs** from `plans/docs-content.md`.
7. Merges of `main` (G8, G11) and `plans/framework.md`.

## Behaviour changes

Named in the commits that make them; no other expected output changed.

- **DMs:** award, userinfo and members answer the framework's "This command cannot be used in a PM" (they said "This command cannot be used in PMs!" with two links, and members "something something pms"). Text remindme keeps "remindme is not supported in PMs".
- **/ping** loses its leading space ("Pong!"): the old router's empty result marker.
- **Wire format, same meaning:** allowed_mentions lists empty users and roles; interaction answers carry empty components; channel messages don't send discord.js's tts/enforce_nonce defaults.
- **A new reminder's row** is a feature event (above); old rows are migrated.
- **Text remindme's argument errors** come from the framework's parser (the first line, the usage, is the same; the details are G11's /arg page texts).
- **Docs** (commit 6): every summary, description, usage, argument description and example; the usage lines in argument errors change with them; /help/fun rewritten; the timer error page deleted.
- Not visible in tests:
    - award pads by the member's nickname or display name, fetched over REST; before, only when discord.js had the member cached (else the username). The pinned case was cached, so its output is unchanged.
    - members counts a role's members with `GET /guilds/:guild/roles/member-counts` (one request) and the server's members from the gateway's count, instead of fetching every member over the gateway (with a typing indicator while it did).
    - stats' "Handled in" counts from when the message was sent (its id), not from when the bot started handling it; "Took" is computed as before (the reply's id minus the command's).
    - inspirobot downloads the image itself and uploads it (discord.js did that for it).
    - minesweeper's second fun check is gone (the command's `requires` already checks, with the same text).
    - Usage results count refusals as `denied` and bad arguments as `usage`.

## Bugs fixed

- **8** `createTimer`'s timer list grew forever (`src/lib/timer.ts`, used by quickrank): a reset now empties the list it clears. G10 itself doesn't use the timer; G6 does.
- **13** `userinfo` on someone who isn't in the server was an internal error: it shows when they joined Discord and leaves out the server join date.
- **Found while pinning:** a minesweeper board one square high was an internal error, and one square wide had a second, hidden column (the corner's four squares were cleared whether the board had them or not).
- **Follow-up from G7:** `fun enable` suggested `ip!<game>` whatever the server's prefix; it uses the prefix now (with `set prefix`'s rule for a prefix ending in a letter or digit), on slash too, since the suggestion is a text command. This is in G7's file.

## Framework changes

All additive, unit-tested, in their own commits; `plans/framework.md` updated (§2.4, §2.6, §2.7, §2.11).

1. `GuildState.memberCount(guild)` (GUILD_CREATE's count, followed on joins and leaves), `size` and `shardOf` on `ctx.guilds` (`shardOf` has G11's exact shape; the two merged as one).
2. `ctx.discord.dm(user, view)`, `member(guild, user)` and `user(user)` (undefined when Discord has none), `roleMemberCounts(guild)`. The edge allows `GET /guilds/:guild/roles/member-counts` (read only); the fake Discord answers it. `testCtx` records DMs and takes users, members and counts.
3. `arg.roles({ fuzzy })`: argumentparser.ts's manyRoles (every role with the name, or every similar name, instead of the several-roles error). `role` and `roles` share the lookup.
4. `reply(…, { onSent })`: a text reply's channel and message id once posted (stats edits in how long sending took; eval's joke edits its first answer). `Msg.replyTo`: a `message_reference`. Both throw on an interaction answer (no message id there; it can't reply to a message).
5. `docsUsage(ctx, path)`: `Info.docs(path, "usage")`.
6. Timed events get `{ due }` as `run`'s third argument (the row's time), so a late reminder says so without keeping its due time in its data.
7. `ShardHelper.processStats()`: every bot process's numbers without a discord.js client (for stats).

## Files outside the group's

- `src/bot/features/settings/commands.ts` (G7): the `fun enable` fix; the prefix-with-a-space rule is now one helper both replies use.
- `src/edge/policy.ts`, `tests/edge/policy.test.ts`: the member-counts route.
- `src/transport/guilds.ts`, `tests/unit/guild-state.test.ts`: member counts, `shardOf`.
- `src/ShardHelper.ts`: `processStats()`.
- `src/fancy/lib/event_eval.ts`, `src/fancy/lib/TimedEventsAt2.ts`: the due time; the reminder path and late note removed after the migration.
- `src/lib/timer.ts`, `tests/unit/timer.test.ts`: bug 8.
- Shared one-line lists: `src/commands/fun.ts`, `src/SlashCommandManager.ts`, `src/fancy/fancyuser.ts`, `src/bot/features/index.ts`.
- `tests/harness/fake-discord.ts`: nicknames, the member-counts route.
- Tests changed with reasons in their commits: `slash-commands.test.ts` (/ping's space, the stored reminder's shape, allowed_mentions), `security.test.ts` (remindme's usage line, docs), snapshots of `boot` and `registration-order`.

## Checks

- At the branch head (`main` merged at `d466e0d`, with G8 and G11): `npm test` on SQLite, 78 files, 765 passed and 1 skipped; on Postgres 16 (`TEST_PG_URL`, local server, `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1` as CI), 78 files, 767 passed (the migration test runs on both there). `npm run lint`, `npm run knip`, `npm run format:check` pass.
- The full suite also ran after the pins, after merging G8, at the port commit and after merging G11; the framework and fix commits ran their affected tests, unit tests and lint. One run failed only on a ping miss recorded into a DM snapshot; the port commit fixed that pin.

## After the review

The review (`plans/progress/review-G10.md`, verdict BETTER) fixed two things on its branch, merged here: members with @everyone counts every member again, as on main, and inspirobot downloads only an https image on inspirobot.me, with limits. Its three report-only notes:

- **remindme's new slash form shows in help and on the website**: the command page now describes both forms (text and /remindme), where before /remindme had no page. Intended (one command, both forms).
- **A failed reminder's error report lost `user_id`**: the scheduler's error context for a feature event has only its kind (it never reads a feature's data, which for reminders is the message). Left as is: a report still names the guild and the kind; adding ids per feature would need a hook in timers.ts.
- **award's member fetch failed on a Discord 5xx**, where main read discord.js's cache: fixed after the review. A failed lookup (member or user) is logged and the award is padded as for an empty name (`src/bot/features/fun/names.ts`, unit-tested).

## Follow-ups

- **`members` on a huge server** reads the gateway's member count, which needs the guild's GUILD_CREATE `member_count` (always sent) and the members intent (the bot has it) to stay right.
- **stats** still reads discord.js through `ShardHelper` (process stats are `client.guilds.cache.size` and `client.users.cache.size` per process): D2 should count from `GuildState` and the transport's caches.
- **Reminders** can't be listed or cancelled, and a DM that fails (DMs closed) is an expected Discord error, dropped silently (unchanged; docs-content's product issues).
- **The joke commands** (pong, cube, play, accept all, vdb, botdev, notdev, load, snek, eval) are left off /help/fun as docs-content asks, but still show in `ip!help` lists and the website: they need the docs `hidden` flag G8/G11 asked for (framework).
- **`ip!play` and `/play`** share a name and do unrelated things (docs-content); `ip!play` is the fake music player (G10), `/play` the games (B2.3).
- `src/messages/fun.ts` keeps only `fun_disabled`, for the old router's fun check (goes with D1).
- `onSent` on interaction answers would need the message id (`with_response`, or a GET of `@original`): not built, nothing needs it.
