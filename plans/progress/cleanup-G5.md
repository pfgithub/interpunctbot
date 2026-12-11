# G5: tickets on the framework

_Branch `claude/cleanup-G5`. All of `/ticket`, the text `ticket …` group, `createticketbtn`, the ticket reactions and the custom_id prefixes move to `src/bot/features/tickets/`, extending B2.2's ticket creation. `tickets/legacy.ts` (B2.2's lazy bridge) is gone._

## What moved

| file in `src/bot/features/tickets/`                  | what                                                                                                                                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                                           | the feature: commands in /ticket's order, the `ticket` slash group, the disable element, the routes `CREATETICKET`, `TICKET_CLOSE`, `TICKET_CLAIM`, the timed events, the hooks, the docs pages; exports `ticketOwner` (for G6) |
| `commands.ts`                                        | the setting commands (category, welcome, transcripts, ping, autoclose, deletetime, diagnose, creatorcanclose, dmonclose, logs, info) and the setup's next-step suggestions                                                      |
| `invitation.ts`, `disable.ts`                        | `ticket invitation`; `ticket disable` with its confirmation element                                                                                                                                                             |
| `button.ts`, `setup.ts`                              | `createticketbtn`; `/ticket setup` (the guide, as help shows it)                                                                                                                                                                |
| `create.ts`                                          | B2.2's opening, now with the Close/Claim row, the per-member lock and the full-category answer                                                                                                                                  |
| `close.ts`                                           | closing and the `ticket_delete` timed event                                                                                                                                                                                     |
| `controls.ts`                                        | the Close and Claim buttons                                                                                                                                                                                                     |
| `hooks.ts`                                           | the message hook (transcripts, first message → topic `+`, staff ping) and the reaction hook (🗑️, 📝, the invitation), moved from B3's unported `ticketHooks`                                                                    |
| `logs.ts`, `owner.ts`, `docs.ts`                     | the old logs channel's notices; `ticketOwner(ctx, channel)`; the `/help/ticket` and `/help/ticket/setup` pages                                                                                                                  |
| `messages.ts`, `storage.ts`, `dg.ts`, `autoclose.ts` | B2.2's, extended (welcome `{Mention}`/`{Name}`, `updateTicketConfig`, DG rendering for the replies that used `info.tag`)                                                                                                        |

Deleted: `src/commands/ticket.ts` (1,090 lines), `src/commands/ticketbutton.ts`, `src/slash/ticket.ts` and its SCM table entry (G11's `/ticket setup` handler with it), the unported ticket hooks, `tickets/legacy.ts`. The feature is about 2,000 lines over 16 files, with docs; the old code was about 1,300 lines without them.

## Commits, in order

1. Pins: `tests/scenarios/ticket-commands.test.ts` (29 tests now: the /ticket registration, every subcommand's slash answer and denial, slash warnings, text argument errors, transcripts' and invitation's checks, disable, 🗑️ outside tickets and on a closing ticket, the invitation's reactions, transcripts of the bot's messages and of attachments, a two-process close) and six KNOWN BUG tests.
2. Framework (each its own commit, unit-tested; see below).
3. The port (behaviour changes listed in its commit and below).
4. One commit per fix: known bugs 2, 4, invitation-less tickets, the welcome's `{Mention}`/`{Name}`, known bug 6 (durable delete, no double close), the double-press race, the full category, `for_guild` as text (pinned first).
5. The guide pages into `docsPages` (text unchanged), Close/Claim buttons, the docs from `plans/docs-content.md`, `plans/framework.md`.
6. Merges of `main`: G8, G11, G1 and G4, G10.

## Behaviour changes (each named in its commit, tests changed with it)

- **Close and Claim buttons** on new ticket headers instead of the 🗑️ and 📝 reactions; the requested emoji is still added as a reaction. The buttons answer refusals privately ("You cannot close your own ticket after sending messages in it.", "This ticket is already closing.", "You can't claim your own ticket.", …). 🗑️ and 📝 keep working on every ticket, so headers already posted keep their controls.
- **`ticket disable`** is a stored element: the press updates the prompt to the result; only the person who ran it can press, and the press re-checks Manage Server or the bot manager role (known bug 2). On slash the prompt is the answer (it was "✓" plus a channel message).
- **Durable delete** (known bug 6): `ticket_delete`, a row when a minute or more away (the default). 🗑️ on a closing ticket does nothing while the delete is pending; if it was lost, 🗑️ posts the notice again and schedules it (no `closing-closing-…` rename, no second log notice or DM).
- **No invitation needed**: transcripts, the first-message ping and topic `+`, 🗑️ and 📝 need only the category. (Before, button-opened tickets on such servers were never marked active, so autoclose closed them after the creator wrote: B2.2's KNOWN BUG.) The DM on close names the server when there's no invitation channel (it was `<#Server name>`).
- **`ticket invitation`** checks Manage Channels in the ticket category (known bug 4); the error names it.
- **The welcome** fills in `{Mention}` and `{Name}`, as `/ticket welcome` promised (DOC1).
- **Two quick presses** (or reactions) open one ticket: one request per member at a time, and a just-created ticket counts until guild state knows it.
- **Full category**: the button answers "The ticket category is full: …" without asking Discord (was the internal error, reported).
- **Slash**: `/ticket ping` and `/ticket welcome` send warnings and the confirmation as the answer and followups (the old router posted everything after its first answer as channel messages); `/ticket ping`'s option is optional, so slash can turn the ping off; `/ticket category` offers categories only; `/ticket setup` and `/ticket diagnose` lose a leading space.
- **Text**: `ticket category` accepts a channel mention; `createticketbtn` takes the rest of the message as the label, backticked or not (several words were a usage error); `ticket diagnose` drops "TODO".
- **Docs**: every summary, description, usage, argument and example from `plans/docs-content.md`, adjusted to the above; `createticketbtn`'s page moves to `/help/ticket/createticketbtn` and is listed on `/help/ticket`; `ticket category`'s common problems say which permission to turn on in which overwrite (the STE sample finding). The next-step suggestions quote the new summaries.
- **Registration, not visible to users:** /ticket's subcommands no longer send `default_member_permissions: null` (the old SCM table set it on every subcommand; Discord ignores it there and the sync's comparison drops null), and the duration options are written out with `autocomplete: false` (`arg.duration({ autocomplete: false })`, the same as no suggestions). Both only change the payload's JSON; together with the new descriptions they cost one re-post of /ticket on deploy.
- Small: the close's error messages carry no error code (the error is still reported); the old logs notice gets the user's name from a REST fetch (discord.js's cache before); the invitation removes the member's reaction once, not twice. Interaction answers carry `users: []`, `roles: []`, `components: []` (framework JSON, as in B2.2's review).

## Framework and infrastructure changes (additive, unit-tested)

- `DiscordFacade`: `editChannel`, `deleteChannel`, `fetchMessage` (with reactions), `reactionUsers`, `removeReaction`; `testCtx` records the writes. G5 also had `dm` and `user`; G10's versions won in the merge, and G10's `DiscordUser` gained `discriminator` and `avatarUrl` (as discord.js's `displayAvatarURL`) for the old logs notice.
- `ctx.isScheduled(search)` (also on the background ctx; `Runtime.isScheduled`, `TimedEventsAt2.isEventScheduled`): whether a row or this process's timer with that search waits. Test runtimes gained `isScheduled: async () => false`.
- Event hooks get a ctx: `EventCtx` for message hooks (guild undefined in DMs), `BackgroundCtx` for reaction hooks; `framework.eventCtx`.
- `replies(...)`: several messages in one response (tests in `tests/unit/framework/several-replies.test.ts`).
- `arg.channelByName({ types })`.
- `ctx.docs.body` (G11's shape; G11's version won in the merge).
- `GuildState`: `ChannelView.categoryId` (a channel's category; `parentId` stays a thread's parent).
- Migration `20261211160000_timed_events_for_guild_text`: `timed_events_at2.for_guild` becomes varchar(32), so SQLite reads it back exactly (checked with a row on both databases, up and down; its index is kept).
- Not done, by decision: routing stored timed events to the guild's process. The ticket events read Discord over REST and the database only, and the one cross-process case (🗑️ during process 0's delete) uses `isScheduled`. `plans/framework.md` §2.11 says so.

## Files outside the group's

`src/bot/framework/{args,context,events,framework,index,interactions,response,runtime,testing,text,timers}.ts`, `src/transport/guilds.ts`, `src/fancy/lib/{TimedEventsAt2,event_eval}.ts` (the query, a comment), `src/dispatcher.ts` (passes the hook ctx), `src/bot/features/{index,unported}.ts`, `src/SlashCommandManager.ts` (the `ticket` entry), `index.ts` (the import), `src/commands/fun/buttongames/tictactoe.ts` (the ticketbutton import), `src/metrics.ts` and `nix/tests/monitoring-fixtures/bot.prom` (the timed-event kinds in a help text), `migrations/`, `tests/unit/framework/*` (runtime fakes, new tests), `tests/unit/guild-state.test.ts`, `tests/scenarios/{timed-events,help}.test.ts`, the boot, registration-order and wire snapshots, `plans/framework.md`.

## Follow-ups found

- **G6**: quickrank parses the ticket topic itself (`src/events/quickrankReactions.ts`, the first number in the topic); use `ticketOwner(ctx, channel)`. The plan's quickrank button on ticket headers is G6's.
- A 🗑️ in the owner process can still close a ticket twice in the moments between process 0's rename and its delete row (the in-process lock covers one process). Rare and harmless (a second notice); routing timed events by shard would remove it.
- A delete or autoclose under a minute is still an in-memory timer (lost on restart), as for autodeletes; the docs say so.
- The reaction path opens nothing when the category is full (as before, now without an error report); admins learn it only from the button or the docs.
- `ticket logs` and `ticket info` are public docs pages (no hidden flag; G11's follow-up).
- The download of transcript attachments (`hooks.ts`) and G8's spoiler download are the same few lines: a shared helper could go in the framework when a third user appears.
- The fake Discord answers an external stub without `status` with 404 (`tests/harness/fake-discord.ts`); discord.js never checked, `fetch` does. Tests that stub downloads should set `status: 200`, or the fake could default to 200.
- `docs-content.md`'s ticket audit items now done are: the welcome promise, invitation-less tickets, the in-memory timers, disable's confirm, diagnose's "TODO", `createticketbtn`'s page. Still open as product questions: any reaction on the invitation opens a ticket, staff-only closing, no way to turn transcripts off or set the double-join/self-assign texts (and `enable_assignment` has no command, so Claim appears only on servers that had it seeded).

## Reconciled with G9 (merge of `main` after the review)

- **Hooks:** G9's model, which handles DMs explicitly: a message hook gets a `BackgroundCtx` for the message's guild, or `undefined` in a DM (`framework.messageHooks`). G5's `EventCtx` and `framework.eventCtx` are gone. Reaction hooks get a `BackgroundCtx` through `framework.reactionHooks`, the same way. G9's member hooks and its welcome/pinbottom hooks are unchanged.
- **Warnings:** G9's `withWarnings` replaces G5's `replies()` (same output); the ticket ping and welcome use it, and G5's replies test is gone.
- **Stored pings:** the ticket ping and welcome use G9's `setterMentions`/`hasMentionEveryone` and `textWithMentions` (G5's own adapter and `storedText` are gone).
- **`FetchedMessage`:** one type, G9's fields plus `reactions` (optional; the runtime sets it), one runtime `fetchMessage` with both sides' error codes.
- **Permissions:** the bot's permissions in a channel come from `GuildState.permissionsFor(guildId, …)` through `botPermissionsIn(ctx, channel)`, so another server's channel gives none.
- The transcripts test waits for the copy of its own message (`/: my request$/`): the header's copy from the gateway event could arrive after the test's mark.

## Checks

At the head (after merging the review branch and `main` with G9 and R1): `npm test` 90 files, 918 passed and 1 skipped (SQLite); `TEST_PG_URL=… npx vitest run` 90 files, 920 passed (Postgres 16); `npm run lint`, `npm run knip`, `npm run format:check` clean; `npm run website:build` builds and its link check passes. The registration-order test's sanity check is now "more than 50 old-router commands" (88 are left). Each commit was checked with lint, knip and format and the ticket and framework tests; the full suite ran at the port, at each merge and at the end. One intermediate commit (the Close/Claim one) had a test type error, fixed before it was pushed. The first Postgres run found two tests reading the JSON column with `JSON.parse` (fixed in `19a1e65`).
