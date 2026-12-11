# Review: G5 (tickets)

_Reviewer did not write the code. Reviewed `claude/cleanup-G5` at 483cf24 (main merged to 8ae93a4e; main has moved only in `plans/cleanup.md` since then) against `origin/main`, reading the code before and after, not only the report. Fixes are on `claude/cleanup-G5-review`, based on 483cf24._

## Verdict: BETTER

One port replaces 1,300 lines over three files plus the unported ticket hooks and B2.2's lazy bridge with one feature in 16 files, with docs and tests. Five known bugs are fixed, each pinned first. The ticket delete survives restarts, and a 🗑️ during process 0's delete no longer renames a ticket `closing-closing-…` or sends a second log notice and DM. The plan calls for every user-facing change, or each is a named fix. I found one parity regression with a cross-server angle and one dead link. Both are fixed on the review branch, and neither needs the worker to redo anything.

## Must-fix (both done on `claude/cleanup-G5-review`)

1. **Transcripts and the old logs channel were looked up without checking their server** (`4f9a8f3`).
    - Main resolved both channels through the guild: `guild.channels.resolve`, and `guild.channels.fetch`, which throws for another server's channel. The port used `ctx.guilds.channel(id)` (any guild the process holds) and `discord.fetchChannel(id)` (any channel the bot can see).
    - Effect: with another server's channel id in the stored `ticket` settings, every message in a ticket would be copied into that server's channel, and so would the "Created ticket" and "Closed by" notices.
    - Reach: the commands only accept channels of the server (`arg.channel` checks `guildId`; slash options are resolved by Discord), so this needed a hand-edited row. Main's old commands also scoped by guild, so existing rows should be clean. It was still a loss of a guard main had.
    - Fix: `FetchedChannel` gains `guildId`, and `transcribe` and `logNotice` check it. The new test (`a transcripts or old logs channel in another server gets nothing`) passes on main's code (ff194b4, the pins' commit) and failed at 483cf24.
2. **`/help/test/createticketbtn` answered 404** (`f8abe6c`). Main's site had that page, and main's usage errors linked it. `website/redirects.json` now sends it to `/help/ticket/createticketbtn/`. Checked in the built site; check-links passes (249 pages).

## 1. Parity

**Registration.** I captured every `POST /applications/:app/commands` body on main and on the branch with a throwaway boot test, and diffed them. Only `ticket` differs.

| difference                                                             | named?                                                                  |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| every description (docs-content)                                       | yes (docs)                                                              |
| `category.category`: `channel_types: [4]`                              | yes                                                                     |
| `ping.who`: `required: false`                                          | yes                                                                     |
| subcommands lose `default_member_permissions: null`                    | no; it means nothing on a subcommand, and the sync's normalize drops it |
| `autoclose.time`, `deletetime.time`: `autocomplete: false` written out | no; the same as leaving it out                                          |

The top-level fields (`dm_permission`, permissions) are unchanged. The descriptions change means one PATCH of `/ticket` on deploy.

**Answers.** I checked the pin snapshots from 61e5249 to the head. Every changed answer is one of these:

- a named change: followups, the disable element, `ticket category` taking a mention, `createticketbtn` labels, no leading space, no "TODO";
- a KNOWN BUG flip;
- the framework's interaction JSON (`users: []`, `roles: []`, `components: []`);
- docs text: CmdSummary lines, and the `/arg` error wording, which main changed after the pins (shown by running the pins on current main, where only those two tests fail).

**Permissions.** Every settings command requires `guild` and `manage_bot`, as `perms.runner` did. `ticket logs` has no requirement, as before. `createticketbtn` needs `manage_bot`. Close and Claim, like 🗑️ and 📝, are open to anyone who can see the ticket, with the same creator and Manage Channels checks.

**Hooks.**

- Transcripts, the first-message ping and topic `+`, and 🗑️/📝 match main, except that no invitation is needed now (named fix).
- The invitation reaction removes the reaction once (named).
- Hook order: tickets' hooks now run at tickets' place in the list, before customCommands and fun, which have no message hooks. Tickets still come before pinbottom and quickrank, as before.

**Small unnamed changes, acceptable:**

- A transcript post that fails is `log.warn`ed instead of `reportError`ed.
- When process 0's autoclose closes a ticket on a server with no invitation and the guild isn't cached in process 0, the DM says "the server" instead of the server's name. The named change covers the no-invitation case only in the owner process.

## 2. Security

| element                                        | what a forged id or press can do                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TICKET_CLOSE`, `TICKET_CLAIM`                 | Nothing: the custom_id carries no data. Both act on `ctx.channelId` (the channel the press happened in), and only if that channel is in the presser's guild's ticket category and named `ticket-`/`closing-` (`isTicket`). The creator check uses the presser's roles in that guild. |
| `E                                             | TICKET_DISABLE                                                                                                                                                                                                                                                                       | …`  | The element has no guild in its state, but `update` requires the presser to be `state.by` and checks `manage_bot` against the presser in the guild where the press happens (known bug 2's re-check, verified). It clears that guild's settings. So a copy pressed elsewhere can only disable tickets on a server where the asker is an admin. Nit: storing the guild and comparing would make it airtight. |
| `CREATETICKET` (old `#n#CREATETICKET` and new) | Same prefix as main and B2.2; the `#n#` prefix is stripped. Opens a ticket for the presser in the presser's guild only.                                                                                                                                                              |
| reactions (🗑️, 📝, invitation)                 | The channel and message come from Discord's event, in `ctx.guild`. The category comparison ties the channel to that guild.                                                                                                                                                           |
| `ticket invitation`                            | The link's guild must be this one, the channel must be this guild's (`guildId` checked) before `fetchMessage`, and Manage Channels is checked in the ticket category (known bug 4, verified; skipped when the category is unset or unknown).                                         |
| transcripts                                    | Each message is copied from its own channel, labelled with that channel's topic owner, so nothing mixes between tickets. The target channel was not checked for server: fixed (must-fix 1).                                                                                          |
| stored events                                  | `ticket_delete` and `ticket_autoclose` act on channel ids the bot stored itself; users can't write those rows.                                                                                                                                                                       |

## 3. Old tickets and stored data

- 🗑️ and 📝 work on any ticket (tests cover headers posted before a restart). Old `CREATETICKET` ids keep working. `ticket_autoclose`'s kind and payload are unchanged, so B2.2's rows still fire.
- **Migration 20261211160000.** I ran it with a row whose `for_guild` is 1234567890123456789, through up, down, up, on SQLite and on Postgres 16:
    - SQLite reads the value back as `"1234567890123456789"` after up, and as the old lossy number after down.
    - Postgres is exact throughout.
    - All indexes survive on both databases, including SQLite's partial `idx_timed_events_at2_pending`.
    - The earlier reminders migration casts `for_guild` itself, so it is unaffected.

## 4. Concurrency (2 processes; stored events run in process 0)

- `ticket_delete.run` uses REST and the database only. `isScheduled` reads the row, so it works across processes for deletes of a minute or more.
- **Double-close window.** A 🗑️ or Close in the owner process during process 0's autoclose can close a second time between process 0's rename (`editChannel` done) and its `ticket_delete` insert: one message send plus one insert, a few hundred ms.
    - Effect: a second "Ticket closed" notice and a second delete row, whose run finds the channel gone. No second rename, log notice or DM.
    - The same happens for a whole sub-minute delete time when process 0 schedules it, because that delete is a timer in process 0 that the owner can't see.
    - Main, in the same race, renamed to `closing-closing-…` and sent everything twice. Acceptable.
- **Two quick presses across processes.** One guild's interactions and reactions reach one process (the edge relays shards by `id % n`), so the per-member promise chain plus the 30 s "just created" map is enough.
- **Timers under a minute** (delete or autoclose) are lost on restart. Not a regression: on main every delete was a `setTimeout`, and B2.2 already had this rule for autoclose. The docs say so.

## 5. Pin first

- The pins (61e5249, ff194b4) are test-only. Their ticket-commands, tickets, ticket-create and timed-events tests pass at ff194b4 (79 tests), and b26c11a's for_guild KNOWN BUG passes before its fix. Every later expected-output change is named in its commit or is a KNOWN BUG flip (fa99d67, 5d75169, 2f280c0 ×2, 4472903, 70bab36, 2535b88, 64ec527).
- The registration-order threshold of `> 50` is sound. It only proves the dump ran (88 old-router commands are left), and the exact snapshot still pins the list. As ports continue it will need lowering again; `reg.docs.length` or `> 0` would last longer.

## 6. Named behaviour changes

- **Close and Claim buttons:** called for by the plan in `plans/modernization.md` ("Buttons over reactions": ticket close/assign → "Close"/"Claim" buttons with the same checks; old reaction handlers kept) and in `plans/framework.md` §3.3 (G5: "Create/Close/Claim buttons"). Allowed.
- **Slash warnings as followups:** the framework's way. The old router posted them as channel messages. Allowed, as in other ports.
- **`/ticket ping` turning off:** the text form already accepted no text, and the old slash description said "do /ticket ping to unset", which a required option made impossible. A fix of a broken promise. Allowed.
- **The createticketbtn page move:** fine with the redirect (must-fix 2). `help createticketbtn` finds the command by name.
- Also accepted:
    - multi-word `createticketbtn` labels;
    - the full-category answer;
    - the `{Mention}`/`{Name}` fill-in (DOC1);
    - the logs notice fetching the user over REST (`username#discriminator`, as main).

## 7. Framework additions

- **The facade calls** (`editChannel`, `deleteChannel`, `fetchMessage`, `reactionUsers`, `removeReaction`): thin, typed, recorded by `testCtx`. `fetchMessage` maps 10008, 10003 and 50001 to undefined.
- **`DiscordUser.discriminator` and `avatarUrl`:** optional. The default-avatar index matches discord.js (`(id >> 22) % 6` for new usernames, discriminator `% 5` otherwise).
- **`ctx.isScheduled` / `Runtime.isScheduled` / `isEventScheduled`:** rows plus this process's timers, documented as such.
- **`EventCtx` and `BackgroundCtx` for hooks**, **`replies()`**, **`arg.channelByName`** (guild-scoped in text, Discord-resolved in slash) and **`ChannelView.categoryId`**: all fine.
- **Mine:** `FetchedChannel.guildId`.

**Conflicts with G9** (`claude/cleanup-G9` aeeb61b). Not reconciled. G9 branched from an older main, so a trial merge also conflicts in files main changed since.

- **`FetchedMessage`:** G5 has `{ id, reactions }`, G9 has `{ id, channelId, authorId, content }`, both in `context.ts` with their own runtime `fetchMessage` and testing fakes. Merge into one type with every field; keep G5's error-code mapping (10008, 10003, 50001).
- **Message hook ctx:** G5 has `run(msg, ctx: EventCtx)`, always a ctx whose guild is undefined in DMs, built in `dispatcher.ts` with `framework.eventCtx`. G9 has `run(msg, ctx: BackgroundCtx | undefined)`, built by `Framework.messageHooks` with a `ctxFor` callback. Pick one: tickets checks `ctx.guild`, pinbottom checks `ctx`.
- **Reaction hooks:** G5 adds `ctx: BackgroundCtx`. G9 leaves them alone but adds `memberAdd` and `memberRemove` hooks with a `BackgroundCtx`.
- **Textual conflicts in both branches:** `dispatcher.ts` (`onMessage`), `events.ts`, `framework.ts`, `context.ts`, `runtime.ts`, `testing.ts`, `features/index.ts`, `unported.ts`, `SlashCommandManager.ts`, `index.ts`, `plans/framework.md` §2.11, and the registration-order snapshot.

## 8. Checks

| check                    | 483cf24 (G5)          | review head                               |
| ------------------------ | --------------------- | ----------------------------------------- |
| `npm test` (SQLite)      | 870 passed, 1 skipped | 871 passed, 1 skipped                     |
| `npm test` (Postgres 16) | 872 passed            | 873 passed                                |
| `npm run lint`           | clean                 | clean                                     |
| `npm run knip`           | clean                 | clean                                     |
| `npm run format:check`   | clean                 | clean                                     |
| `npm run website:build`  | passes (248 pages)    | site build + check-links pass (249 pages) |
