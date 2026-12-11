# Review: G10 (fun commands)

_Independent review of `claude/cleanup-G10` at `90997be` (main merged at `d9990d5`) against `origin/main`. My fixes are on `claude/cleanup-G10-review`._

## Verdict

**BETTER than main**, once must-fix 1 is in (fixed on this branch). Every moved command keeps main's answers apart from the named changes. eval is exactly as restricted as before. The reminders migration is sound on SQLite and Postgres. Known bugs 8 and 13, both minesweeper edge cases and `fun enable`'s prefix are fixed, each pinned first. The framework additions are small and unit-tested.

## Must-fix (fixed here)

1. **`ip!members @everyone` said "0 members (0.00%)"**. Main says every member (100%). `GET /guilds/:guild/roles/member-counts` leaves out @everyone; Discord's docs say "Does not include the @everyone role". The fake Discord copies that correctly, but no test asked about @everyone. `arg.roles` matches the everyone role by name (`@everyone`) and by id (the guild's id). Fix `96acaab`: @everyone counts as the server's member count. The new test passes on main's code (I ran it at `b7591d7`, the pins commit) and failed on `90997be`. Test and fix are one commit so that each commit passes.

## Hardening (fixed here)

2. **inspirobot's download** (`2eebbd0`). The bot downloads whatever URL the API's text gives, which was unbounded: any host, plain http, redirects followed, no timeout and no size limit. Now the URL must be https on `inspirobot.me` or a subdomain. Redirects are refused, each request times out after 15 s, and the image is cut off above 8 MiB, read as a stream. Main was worse here: discord.js did the download and took a string that isn't a URL as a **local file path** to upload. Nothing changes while inspirobot behaves (its URLs are https on `generated.inspirobot.me`, under 1 MB), and a refused answer is the command's internal error, as a failed download already was. Five new cases cover it. Three fail on `90997be`: an off-site URL, plain http, and an oversized image. The redirect case fails either way in the harness, because a followed redirect leaves the stubbed hosts.

## 1. Parity

- **Registration** (the `registration-order` and `boot` snapshots, main vs the branch):
    - /ping changes only its description.
    - /remindme changes its description and both option descriptions, and drops `"autocomplete": false` on `message` (same meaning).
    - Both move to the end of the list. Order doesn't matter in a bulk overwrite.
    - Neither has `dm_permission` or `contexts`, on main or here. `when` keeps `autocomplete: true` and `message` stays required.
    - Deploying re-posts the commands once. No other text command gains or loses a slash form.
- **Text commands and aliases**: every name is still registered, and `inspireme` is still an alias. Every command needed fun on main and still does. eval and remindme (main's `raw_message`) are `textOnly`.
- **DMs, arguments, words after a command, pings and outputs**: `fun-pins.test.ts` pins all of these on main's code. I checked each later change to the expected output against the named list in `cleanup-G10.md`; they match. Two notes on test changes:
    - The DM `ping`/`pong` pin was loosened to "(the answer or a miss)" because it flaked one time in ten. That isn't a behaviour change.
    - eval's `...N more` is now a fixed `...30 more` (discord.js's key count, pinned exactly).
- **Unnamed, docs-level**: remindme now has a slash form in `slashFormOfTextCommand`, so in-Discord help and the website show `/remindme` syntax for it, as they do for other commands with a slash form. This is fine, but the report should name it.

## 2. eval

It's a joke: it never evaluates anything (main's and the branch's code both pattern-match a few strings). Main's gate was `perms: { fun: true, raw_message: true }`: text only, fun on, no owner check, no aliases, no slash command. The branch has `requires: { fun: true, textOnly: true }` and `slash: false`, with no aliases. **The gate is the same.** `client.token` still answers "no". The `message.reply("…")` path still strips mentions and sends with `parse: []` and empty users and roles, so it can't ping.

## 3. Stored reminders

- **Migration `20261211150000`**:
    - It reads only rows whose event text contains `"send_pm"`, 500 at a time, by id.
    - It rewrites only rows with `kind === "send_pm"`, keeps `for_guild` as text (SQLite snowflakes are safe), and skips a corrupted row.
    - Down reverses it.
    - The unit test runs up and down on SQLite and, with `TEST_PG_URL`, on Postgres 16. It passed on both here.
    - The migrated shape is exactly what `reminder.parse` accepts.
- **Due while the bot was down**: the scheduler claims due rows on startup (`update … set completed = true where completed = false`, atomic), then runs them through `runFeatureEvent` with `due` = the row's time. The late note moved into the feature with the same 5-minute threshold, text and 2000-character guard. `timed-events.test.ts` ("a reminder that was due while the bot was offline says it is late", and the restart test) still passes on both databases.
- **No loss or double-send with two processes**:
    - Claims are unchanged: a row is marked completed before it runs, and a failure is never retried, as on main.
    - Migrations run as `ExecStartPre` of the one `interpunct.service`, before the launcher starts any bot process, so old and new code never share the table.
    - In process 0, `ctx.discord.dm` is `POST /users/@me/channels`, then a send, both over REST through the edge (already allowed, since discord.js used the same route). It needs no cache. The framework runtime is loaded in every process.
- **The removed discord.js DM path**:
    - The DM's text is the same.
    - `allowed_mentions` was `{ parse: [] }` and is now `{ parse: [], users: [], roles: [] }`, which means the same.
    - A DM refused by Discord is still an expected Discord error (`isExpectedDiscordError`), dropped as on main.
    - Not user-visible, ops only: a failed reminder's error report no longer carries `user_id` (only `kind`).
- **Not covered end to end**: an old-shape row going through the migration and then being sent. The unit test checks the shape, and the scenario tests check sending, so I accept that.

## 4. New REST use

- **`GET /guilds/:guild/roles/member-counts`**: it's real. Discord documents it as "Get Guild Role Member Counts" (changelog dated 9 December 2025): "Returns a map of role IDs to the number of members with the role. Does not include the @everyone role." It lists no required permission. `@discordjs/core` 2.x has `api.guilds.getRoleMemberCounts`. The fake returns `{ roleId: count }` without @everyone, which is faithful. The missing @everyone was must-fix 1.
- **The total** comes from GUILD_CREATE's `member_count`, then ±1 on GUILD_MEMBER_ADD/REMOVE (the bot has the members intent). If it's ever unknown, `members` gives an internal error. That should be impossible for a guild the bot is in.
- **award's nickname**: one `GET /guilds/:guild/members/:user` per award; @discordjs/rest queues on a 429.
    - Unknown Member (10007) falls back to `GET /users/:user` (username), as main fell back to the username.
    - Any other failure (5xx) is now an internal error, where main, reading the cache, never failed. That's acceptable for a joke command.
    - The name order is nick, then global name, then username, the same as discord.js's `displayName`.
- **inspirobot**: see item 2.
- **`src/edge/policy.ts`**: one line, `GET /guilds/:guild/roles/member-counts`. It's read-only and minimal. The policy test lists it.

## 5. Pins first

- `b7591d7` pins the commands on main's code. KNOWN BUG 8 (`d6752a7`) and 13 (in the pins) came before their fixes. Each fix flips its pin and gives the reason in its commit.
- The minesweeper "one square wide" KNOWN BUG (`cfbe7c4`) was added after the port. I ran it on main's code: same output, so it's a real main bug.
- `fun enable`'s prefix (`e280ac3`) is G7's code, which is on main.
- Every other change to an expected output (security's usage line, slash-commands' /ping space, allowed_mentions, the stored row's shape, the boot and registration snapshots, the docs text) is named in its commit.

## 6. Named behaviour changes

- **DM answers for award, userinfo and members**: "This command cannot be used in a PM" replaces main's long text with two links (members said "something something pms"). This is the framework-wide `requires.guild` text, accepted in the G11 review and used since B1. I accept it; the owner should know it's a text change. Text remindme keeps "remindme is not supported in PMs".
- **remindme's argument errors**: the first line keeps its shape (`Usage: \`ip!remindme <time> [message]\``, with the usage now from the docs text), and the details are G11's /arg texts. It's the same framework parser every ported command uses. Accepted.
- **Deleting `/help/fun/timer/too-long`**:
    - Nothing in the repo links to it any more (grep; `website:build`'s link check passes).
    - On main only the commented-out `timer` command could show it, so no bot message ever linked to it.
    - A redirect is optional. If wanted, add `"/help/fun/timer/too-long": "/help/fun/remindme/"` to `website/redirects.json`. Not a must-fix.
- **/remindme in a DM** (from reading the code; the fake Discord can't send slash commands in DMs): unchanged. On main, libfancy commands were routes in `slash_command_router`, behind SlashCommandManager's generic "× DMs not supported." check, so libfancy's own "Not supported in DMs" was never reached. The framework gives the same "× DMs not supported." to commands that don't opt into DMs (`interactions.ts`), and /remindme doesn't opt in.

## 7. Bugs fixed

All four are correct and pinned:

- **8**: `timers.length = 0` after clearing. The unit test counts `clearTimeout` per reset.
- **13**: userinfo on someone outside the server shows their Discord join date and leaves out the server line.
- **minesweeper**: the corner clear is limited to the board. 30x1 no longer crashes, and 1x2 has one column.
- **`fun enable`**: the suggestion uses the server's prefix, with the same letter-or-digit spacing rule as `set prefix`.

## 8. Framework additions

- **Additions**: `GuildState.memberCount`, `size` and `shardOf` (merged with G11's identical one); `ctx.discord.dm`, `member`, `user` and `roleMemberCounts`; `arg.roles`, which shares one lookup with `arg.role` (the role error texts are unchanged); `reply(…, { onSent })`, which throws on interactions; `Msg.replyTo`, which throws on interaction answers; `docsUsage`; timed events' `{ due }`; `ShardHelper.processStats`.
- **Duplicates with G8 and G11 on main**: none found. There's no other member, user or DM facade, and no usage helper.
- **Conflicts with branches still in flight** (listed, not reconciled):
    - **G5**: `dm(userId, view): Promise<void>` and `user(userId): Promise<FetchedUser>` (with discriminator and avatarUrl). These are the same names as G10's with different types (`dm` → `{ id }`, `user` → `DiscordUser | undefined`), so one shape has to win. G5 also edits `timers.ts` (`isScheduled`, `EventCtx`) and `TimedEventsAt2.ts`, next to G10's `due` parameter, and edits `guilds.ts`.
    - **G4**: `response.ts` adds `deleteAfter` to the same `reply` variant and options as `onSent`, and its `text.ts` (147 lines) rewrites the reply path G10 changed to return message ids.
    - **G9**: `response.ts` (`warned`, which overlaps G5's `replies`), `message.ts`, `context.ts` (`fetchMessage`, also in G5) and `text.ts`.
    - **G1**: `args.ts`, next to `arg.roles`.

## 9. Checks

At `claude/cleanup-G10-review`:

| check                    | result                                                         |
| ------------------------ | -------------------------------------------------------------- |
| `npm test` (SQLite)      | 78 files, 771 passed, 1 skipped                                |
| `npm test` (Postgres 16) | 78 files, 773 passed, including the migration test on Postgres |
| `npm run lint`           | pass                                                           |
| `npm run knip`           | pass                                                           |
| `npm run format:check`   | pass                                                           |
| `npm run website:build`  | pass; links OK, 247 pages                                      |

Postgres ran with `TEST_PG_URL` on a local server and `INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1`, as in CI. `npm test` on SQLite at `90997be` (before my commits) also passed: 765 passed, 1 skipped.

## For the report or follow-ups

- Name the `/remindme` slash form now shown in help and on the website.
- The reminder error report lost `user_id` (ops only).
- Optional redirect for the deleted timer page.
