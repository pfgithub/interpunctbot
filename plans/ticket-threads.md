# Tickets as private threads

Not started. Today a ticket is a text channel `ticket-<user id>` in the ticket category
(`src/bot/features/tickets/create.ts`), so a server has at most 50 open tickets
(`CATEGORY_MAX`, Discord's channels-per-category limit), and all of a ticket's state is the
channel's name and topic (`channel.ts`: `closing-` prefix, topic mark `~`/`+`/`×`, the
creator's mention, the forum post's mention). This plan moves new tickets to private threads
under the channel of the Open a ticket button, without breaking servers that use channels.

## How a thread ticket works

- **Opening**: `POST /channels/:button channel/threads` with `type: 12` (private),
  `invitable: false` (the member can't add others), `auto_archive_duration: 10080`. Then
  `PUT /channels/:thread/thread-members/:user` adds the member. The welcome post, the
  question's answer, the staff ping and the autoclose are as today (`create.ts`
  `openTicketNow`, from the channel creation on).
- **Name**: the member's display name, cut to 100 characters (as the forum post,
  `create.ts` `forumPost`). The name is no longer what finds a ticket: staff may rename it.
- **State**: a thread has no topic, so thread tickets get a table, `ticket_threads`
  (`thread_id` primary key, `guild_id`, `owner`, `mark` (unwritten/written/closing),
  `post_id`, `opened_at`), deleted with the guild's data (`src/db/guild-data.ts`) and when the
  thread is deleted. `channel.ts` gets one `ticketOf(ctx, channelId)` that answers for both
  kinds: a channel by `isTicketChannel` and its topic, a thread by its row.
- **Staff access**: someone with Manage Threads in the parent sees every private thread in
  it. The panel's staff menu gives the staff roles an overwrite on the button's channel with
  View Channel, Send Messages in Threads and Manage Threads (as `setStaffAccess` in
  `category.ts` does for the category today); the staff ping (`messages.ts` `staffPing`)
  mentions the roles as now. Role mentions don't add people to a private thread, so the
  overwrite is what lets staff in.
- **Bot permissions** in the button's channel: View Channel, Create Private Threads, Send
  Messages in Threads, Manage Threads (archive, lock, delete, add members). The panel's
  readiness (`panel.ts` `readiness`) checks them there instead of the category's
  (`categoryProblem`).
- **Closing** (`close.ts`): PATCH the thread `archived: true, locked: true` and set the
  row's mark, instead of renaming to `closing-…`. The notice with Reopen is posted before
  archiving. The delete (`ticketDelete`) deletes the thread after the delete time, as today;
  a new "keep closed tickets" choice in that menu leaves it archived instead, which only
  threads allow.
- **Reopening** (`reopen.ts`): unarchive and unlock, mark written; the same route works,
  since Discord delivers the Reopen press in an archived thread (the bot answers with an
  update after unarchiving).
- **Discord's own archiving**: a thread quiet for a week is archived by Discord, not locked;
  the member's next message unarchives it. The bot treats archived-but-not-locked as open.
- **Autoclose** (`autoclose.ts`): unchanged; `openTicket` reads the mark from `ticketOf`.
- **Transcripts** (`events.ts`, `transcripts.ts`): the message hook today only looks at
  channels in the ticket category; it also takes a thread with a `ticket_threads` row
  (guild state knows a thread's `parentId`, so the lookup is skipped for other channels).
  The forum post id moves from the topic to the row.
- **One open ticket per member**: `existingTicket` looks for a channel named
  `ticket-<id>` and for an open row of the member, so a member with a channel ticket from
  before the switch doesn't get a thread too.
- **Limits**: no category cap; Discord allows 1000 active threads per server, so the
  "full" answer stays, with that number.
- **Reactions** on the invitation message (`events.ts` `onTicketReaction`) open a ticket
  the same way, in the invitation's channel.

## Staging the migration

1. **Recognise thread tickets, make none.** Ship the table, `ticketOf`, and every handler
   (Close, Claim, Reopen, 🗑️/📝, autoclose, delete, transcripts) working on both kinds.
   Nothing creates a thread yet, so nothing changes for anyone, and a rollback of the
   following stages never leaves thread tickets the running code doesn't understand.
2. **Opt in on the panel.** A `mode` in `TICKET_CONFIG` (`storage.ts`), unset meaning
   channels: every stored setting reads as today. The panel gets "New tickets: channels in a
   category / private threads under the button"; in thread mode the category menu is
   replaced by the button's channel checks. Only new tickets follow the mode.
3. **Switching with tickets open.** Channel tickets stay where they are and keep working:
   their detection (category + `ticket-` name + topic) is never removed, and the panel keeps
   the category setting while any channel named `ticket-`/`closing-ticket-` is left in it,
   with a line saying how many. Switching back to channels leaves thread tickets working
   the same way.
4. **Default for new servers.** After stage 2 has been used for a while, a server with no
   ticket settings starts in thread mode (`jsonSetting` default). Existing servers are
   never switched for them.
5. **Rollback.** Stages 2–4 are a panel option and a default: turning them off (or
   deploying stage 1's code) stops new threads, and stage 1's code still closes and
   transcribes the open ones. The table and the `mode` field are additive; old code
   ignores both. Dropping thread support entirely means closing the open thread tickets
   first (a one-off job archiving them), then removing the code.

## Open questions

- Whether staff should get Manage Threads on the parent (it also lets them manage other
  threads there), or the bot should add each staff member to each thread (needs the staff
  role's member list, which needs the Guild Members intent).
- Whether the closed-ticket choice "keep it archived" should be the default in thread mode.
