# B2.2: ticket creation on the framework

Branch `claude/cleanup-B2.2`. Ports the `CREATETICKET` prefix and `createTicket` to `src/bot/features/tickets/`, with the framework additions they need. `/ticket`, the `ticket …` text group, closing, transcripts and the reactions stay in `src/commands/ticket.ts` until G5.

## Commits

1. **Pin** (`tests/scenarios/ticket-create.test.ts`, 23 tests): the channel and its overwrites, the header and its reactions (with and without assignment), anyone can press, an existing ticket (by name anywhere in the server; `closing-ticket-…` doesn't count; the stored doublejoin with {Mention}/{Name}), tickets not set up, category deleted or not a category, category full, no Manage Channels, an overwrite the bot can't copy, the welcome message (none set, transcripts line, `joinmsgMentions`, old configs), no staff ping at creation, autoclose (closes, stays open, channel deleted by hand), a button posted before a restart, autoclose across a restart. The fake Discord now refuses a 51st channel in a category and overwrites with permissions the bot lacks, as Discord does, and has `userDeletesChannel`.
2. **GuildState**: `guildChannels(guildId)` and `overwrites(channelId)`.
3. **Framework**: `timers.ts` (timed event kinds, `ctx.schedule`, `BackgroundCtx`, `framework.backgroundCtx`, `framework.runTimedEvent`), `Feature.timedEvents`, the facade's `createChannel` and `fetchChannel`, `ctx.user.name`. The scheduler runs feature events through a hook in `event_eval.ts` (content kind `feature`); metrics and error reports use the feature's kind. Unit tests: `tests/unit/framework/timers.test.ts`, `tests/unit/guild-state.test.ts`.
4. **Port**: `features/tickets/{index,create,autoclose,messages,storage,legacy}.ts`. The invitation reaction in `ticket.ts` calls the same `createTicket` with `framework.backgroundCtx`. `legacy.ts` imports `ticket.ts` lazily for the two things not ported yet (close, the old logs channel's notice); G5 deletes it. `ticketMessage` (doublejoin/selfassign) moved to the feature and `ticket.ts`'s self-assign uses it.
5. Merge of `main` (B2.1, U1: one conflict, the features list).

## Behaviour changes (each named in the port commit, tests changed with it)

- **Known bug 6, for creation:** an autoclose of a minute or more is a `timed_events_at2` row (search `TICKET_AUTOCLOSE:<channel>`) and happens after a restart. Shorter ones are in-memory timers, lost on restart, as the scheduler keeps autodeletes. The delete timer after closing is still a bare `setTimeout` (G5).
- **Discord refusing the channel** (category full, no Manage Channels, an overwrite the bot can't copy): the press now gets the framework's private "Uh oh! Something went wrong…" and the error is reported. Before, the press stayed "thinking…" forever and the internal error was posted publicly in the button's channel, mentioning the presser (pinned as KNOWN BUG first).
- **Autoclose of a channel deleted by hand:** the timer fetches the channel and stops; before, it posted the notice into the deleted channel (a 404).
- **Autoclose reads the ticket settings when it fires** (deletetime, DM on close, creator-can't-close), not those from when the ticket opened. No test sees this.
- Not behaviour: the button's answers carry `users: []`, `roles: []`, `components: []` (framework JSON); two expectations in `tickets.test.ts` and the registration-order snapshot (CREATETICKET left the old router) changed.

## Found, not fixed

- **KNOWN BUG (pinned, owner G5):** without an invitation set, a ticket opened with the button is auto-closed even after the creator wrote: `onMessage` returns early without an invitation, so the topic stays `~` (test "KNOWN BUG: autoclose: without an invitation set…"). Same cause as the missing transcripts/ping noted in `plans/docs-content.md`.
- **Scheduler, SQLite only:** `timed_events_at2.for_guild` is read back as a JS number, which can't hold a snowflake (`String(row.for_guild)` in `TimedEventsAt2.runBatch`). Harmless for `send_pm`/`delete_message` (only error reports read it); feature events carry the guild in their content instead. Production is Postgres (strings). Owner: whoever next touches `TimedEventsAt2`.
- Two quick presses can still create two channels: the existing-ticket check reads GuildState, which learns of the new channel from the gateway event (the old code had the same race between awaits).
- Not touched, as asked: the ticket welcome `{Mention}`/`{Name}` finding (G5); the scenario test pins that they are sent as written.
- Nothing needed B4's message model: ticket creation sends plain text. The old logs channel notice (an embed) stays in `ticket.ts` via `legacy.ts`, no TODO(B4) needed in this task.

## Files outside `features/tickets` and the framework

`src/commands/ticket.ts` (createTicket and the CREATETICKET handler removed; `closeForInactivity`, `logTicketEvent` exported; the reaction calls the feature), `src/transport/guilds.ts` (two read methods), `src/fancy/lib/event_eval.ts` and `TimedEventsAt2.ts` (the feature-event hook and kind labels), `src/metrics.ts` and `nix/tests/monitoring-fixtures/bot.prom` (a help text), `tests/harness/fake-discord.ts`, `tests/scenarios/tickets.test.ts`, the registration-order snapshot.

## Checks

Every commit: `npm test` (SQLite), `npm run lint`, `npm run knip`, `npm run format:check`. Final, after merging `main`: 574 tests on SQLite and on Postgres 16 (`TEST_PG_URL`); the port commit also passed on Postgres before the merge.
