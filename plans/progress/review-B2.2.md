# Review: B2.2 (ticket creation and timed events on the framework)

_Reviewer's branch `claude/cleanup-B2.2-review`, based on `claude/cleanup-B2.2` at `c2de217`. Reviewed with `git diff origin/main...c2de217`._

## Verdict: BETTER, after one must-fix (fixed on this branch)

With the fix in `ecbaa34`, B2.2 is better than main: autoclose survives restarts, a refused channel no longer leaves the press "thinking…" or posts the error in public, and nothing users see changes by accident. Without the fix it was **worse** in production's layout (two bot processes). Details below.

Commits on this branch:

- `ecbaa34` Tickets: a stored autoclose works in a process that doesn't hold the guild (the fix, plus a two-process scenario test).
- `83479b7` Framework: notes where a stored timed event runs (timers.ts, plans/framework.md).

## Must-fix (fixed): a stored autoclose runs in the wrong process

Production runs two bot processes (`nix/module.nix`, `edge.botProcesses` default 2). The scheduler runs only in the first process and claims every row in `timed_events_at2`. Before B2.2 that was safe because every stored event was a plain REST call. `ticket_autoclose` is not: `closeForInactivity` (in `ticket.ts`) did `client.guilds.fetch(guildId)` and `guild.channels.fetch(channelId)`. For a guild held by process 1, this happened:

- discord.js **cached** the REST guild in process 0 for good. `ip!stats` then counted it twice, since it sums `client.guilds.cache.size` over the processes. `guildDeletion`'s `inCache` check could also see a guild that process 0 gets no events for. That only matters if process 0 handles the sweep, but if it does, the server's data is never deleted.
- The fetched guild has no channels, so `ticketLog` skipped the old logs channel's "Closed by … for inactivity" notice. Main posts it, because there the timer runs in the process that holds the guild.

The new test "ticket autoclose with two bot processes" (`ticket-create.test.ts`) failed on `c2de217`. It saw `GET /guilds/:id` from process 0 and no logs notice. With the logs part fixed and the caching `guilds.fetch` put back, the `ip!stats` check alone still failed. The fix:

- `closeForInactivity` uses the cached guild if this process has one. Otherwise it fetches the guild and the channel with `cache: false`.
- `ticketLog` fetches the logs channel over REST (`cache: false`) only when the process doesn't hold the guild. The single-process path makes the same calls as before.

Left as is (noted, not fixed):

- In the two-process case, the closing guard flags (`__IS_CLOSING`/`__IS_DELETED`) are on process 0's channel object. A 🗑️ press in the owner process during the delete delay after an autoclose can therefore close the ticket a second time. It is rare and harmless: a second notice and a second delete attempt. G5 ports closing anyway, and with it `ticket_delete` as a timed event.
- The general rule is now written down in timers.ts and framework.md: a stored event's `run` must read Discord and the database, not `ctx.guilds` or the discord.js cache. A later feature that needs its event to run in the process that holds the guild needs routing by shard in the scheduler. That is a design decision for whoever needs it, not B2.2.

## 1. Parity

- **custom_id:** `route({ prefix: "CREATETICKET" })`. The framework strips the `#n#` position prefix and splits on `|` exactly as the old router did (`findTarget`). The test "a button posted before a restart still opens a ticket after it" covers buttons that are already posted.
- **Channel:** the same name `ticket-<id>`, type and parent, and the topic `~ <@id>'s ticket`. The overwrites are the category's in Discord's order, plus `{id: creator, type: 1, allow: ViewChannel, deny: 0}`. That is what discord.js sent: it resolved the type from the cached user and sent allow/deny as strings.
- **Existing ticket:** found by name among the guild's channels and threads (`guildChannels`), as `guild.channels.cache` did. The doublejoin text and pings come from the same template logic (`ticketMessage`). A failed reaction is swallowed, as before.
- **Header:** the same text and `withUsers(joinmsgMentions ?? mentionsIn(joinmsg), [creator])`. `storedText` keeps users, roles and everyone; `AllowedMentions.parse` can only hold `"everyone"`, so nothing is lost. Reactions are 🗑️, then 📝 if assignment is on, then the request emoji, in that order.
- **Logs notice:** `logTicketEvent` runs only when `logs` is set. The old `ticketLog` returned early without it, so this is the same.
- **Invitation reaction:** it calls the same `createTicket` with `framework.backgroundCtx`. For a custom emoji it passes `emoji.identifier` (`[a:]name:id`) and for a unicode one the raw name. core's `encodeURIComponent` gives the same route as discord.js's `react()`.
- **Autoclose:** the same notice (`<duration> inactivity`, using the setting from when the ticket opened) and the same `closeTicket(..., inactivity=true)`. The pin commit `0d1021e` passes 45/45 in `ticket-create` and `tickets` against main's code (built and run at that commit).

## 2. Named behaviour changes

All four are named in the port commit, each is a bug fix, and I find them acceptable without owner sign-off:

1. **Durable autoclose ≥ 1 min** (known bug 6, the creation part): a fix. An autoclose under a minute stays an in-memory timer, like autodeletes, and is pinned.
2. **Refused channel creation:** the press now gets the framework's private "Uh oh! Something went wrong…", the error is reported, and nothing is posted publicly. Before, the press stayed deferred forever and the internal error was posted in the button's channel, mentioning the presser. There is no public error post any more (the brief suggested one; the tests check that the button's channel gets nothing). This is a fix. A suggestion for G5, not a must-fix: the old public text said "Invalid Form Body", which hinted that the category was full. The private answer now gives no reason. A specific "the ticket category is full (50 channels)" answer would help admins.
3. **Autoclose of a channel deleted by hand** stops quietly instead of a 404 when posting. A fix.
4. **Settings read when the autoclose fires:**
    - What reads them: the delete delay, DM on close, creator-can't-close (never reached, since the topic is `~`), and the logs channel.
    - The close time does not change. It is the row's time, fixed when the ticket opened. Changing `ticket autoclose` later affects only new tickets, as before (the old `setTimeout` also kept its delay).
    - The delete delay that applies is the current one, and the "will be deleted in X" notice reads the same value, so what users are told matches what happens.
    - A manual 🗑️ close always read the current settings, so autoclose now agrees with it.
    - Nothing closes earlier or later than the ticket's own notice says. Reasonable.

## 3. "Answers carry users/roles/components as empty lists"

Checked on the wire. Neither difference has any effect for real users:

- **"Not set up"** is a new ephemeral message (type 4). `components: []` on a new message adds nothing. With `parse: []`, the extra `users: []` and `roles: []` don't change pings, and the content mentions no one.
- **"Your ticket: <#…>" and "category missing"** are `edit_original` of a deferred ephemeral response, which has no components. `components: []` clears nothing, and channel mentions aren't governed by `allowed_mentions`.
- No old reply depended on the default `allowed_mentions`: both old answers set `parse: []` explicitly. Ticket messages are sent with explicit lists, built as before.
- custom_ids are unchanged, since the button is still posted by `ticketbutton.ts`.

## 4. Timed events

- **SQLite and Postgres:** the full suite passes on both (see Checks). `for_guild` is `bigInteger`. SQLite stores the string exactly, and compares `where for_guild = '<snowflake>'` exactly through INTEGER affinity, so `deleteAllData` and `cancelDeletesInChannel` work. Only reads lose precision. `String(row.for_guild)` in `runBatch` feeds only `reportError` and the error context. `send_pm` and `delete_message` take their targets from the content, and feature events carry `guild` in the content. **Harmless for every existing kind**, as the worker said. Error reports for SQLite rows may carry a rounded guild id, but production runs Postgres.
- **Exactly once:**
    - A stored event is claimed with one `UPDATE … WHERE completed = false … RETURNING`, so a second claimer skips it. Claim-then-run is at most once: a process that dies between the claim and the run loses the event. That is the existing design, documented in TimedEventsAt2.
    - An in-memory event fires once, in the process that scheduled it.
    - Process ownership: see the must-fix above.
- **A bad row:**
    - An unknown kind or bad data throws from `runTimedEvent`.
    - A corrupted JSON row becomes `corrupted`, which throws "unsupported".
    - Both are caught in `runEvent`: the error is reported and the row is marked ERROR. The loop keeps going.
    - If the framework isn't loaded, the row is marked ERROR. That can't happen in practice: `index.ts` imports `runtime.ts` at load, and the scheduler starts on `ready`.
    - No scenario test feeds a bad `feature` row through the loop (nit). The unit test covers the throw, and `timed-events.test.ts` covers the catch.
- **Data deletion:** `Database.deleteAllData` deletes `timed_events_at2` rows by `for_guild`, and feature rows carry the guild there, so they are covered. `data-deletion.test.ts` covers the table generically.
- **Startup:** `setFeatureEventRunner` runs when `runtime.ts` loads, before `initializeTimedEvents` on `ready`.

## 5. Lazy import and the fake Discord

- **`legacy.ts`:** compiled to CommonJS, the dynamic `import()` becomes a `require` at call time. There is no load-order cycle: `ticket.ts` now imports `bot.ts` and the feature, but uses `client` only inside functions. G5 deletes the file.
- **The category limit:** Discord allows 50 channels per category and refuses the 51st with 400 `50035` (`parent_id`: max channels). The fake refuses at ≥ 50 existing children, which is faithful.
- **Overwrite refusal:** Discord lets a bot allow or deny only permissions it has itself, unless it is Administrator, and answers 403 `50013`. The fake does the same, but checks the bot's guild-level permissions, while Discord also counts the parent category's. Close enough for these tests. Note it if a test ever depends on category overwrites for the bot.
- **`userDeletesChannel`:** removes the channel and dispatches `CHANNEL_DELETE`, like Discord. Nit: `splice(indexOf(...), 1)` removes the last channel if the channel isn't in the guild's list. That can't happen in the current tests.

## Other notes

- The worker's "found, not fixed" items (the KNOWN BUG of autoclose without an invitation, the double-press race, the SQLite `for_guild` read) are correctly reported and owned.
- The metrics help-text change (`bot.prom` fixture) and the registration-order snapshot (CREATETICKET left the old router) are expected.

## Checks

- `c2de217` (the worker's head): 574/574 on SQLite and on Postgres 16; lint, knip and format:check pass.
- `83479b7` (this branch, before this file): 575/575 on SQLite (`npm test`) and on Postgres 16 (`TEST_PG_URL=… npx vitest run`); `npm run lint`, `npm run knip` and `npm run format:check` pass. `ecbaa34` changes only `ticket.ts` and the test, and the doc commit after it changes comments and docs only.
- The pin commit `0d1021e`, built on its own: `ticket-create` and `tickets` pass 45/45.
