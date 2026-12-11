# Interaction fixes, editmsg modals, pings an admin can't send (2026-12-10)

Three changes, each pinned by tests that fail on the code before it. Commits on `main`:

|                                                                       | commit                        |
| --------------------------------------------------------------------- | ----------------------------- |
| A. One initial response per interaction, defer before 3 s             | `416f7a1`                     |
| B. editmsg/updatemsg/viewmsgsource off Firebase Dynamic Links         | `122d06d`                     |
| C. Stored texts ping only what their setter could                     | `0db14fc`                     |
| D. sendmsg in a modal; message-creator codes removed (owner decision) | `c8b9dfb`, one box: see below |
| E. `/msgs send`, `/msgs edit`, `/msgs source`                         | `87f7782`                     |
| F. One right-click entry, "interpunct", with a menu                   | `48ae2d2`                     |

## A. Duplicate acks and "Unknown interaction"

**Causes found** (all in the shared layer, `src/SlashCommandManager.ts`):

1. `InteractionHelper.sendRaw` set `has_ackd` only _after_ Discord answered the POST. Old-router commands run from a slash command get an ephemeral ✓ after 200 ms unless they replied; the timer checks `has_ackd`, so a reply still in flight at 200 ms plus the ✓ made a second initial response: "Interaction has already been acknowledged" (logged under `interaction sendraw`). Same for any two responses that overlap.
2. The error path in `on_interaction` built a _new_ `InteractionHelper`, which didn't know the handler had already answered, and replied again.
3. libfancy (`fancylib.ts`: slash commands, context menus, its buttons) posted interaction callbacks with `client.rest` directly, outside the helper.
4. Nothing answered within 3 s for slow handlers (button handlers doing role edits, DB reads; libfancy commands), so their late reply got "Unknown interaction".

**Fix:** `InteractionHelper` is the only thing that sends an initial response, and it records it synchronously, before the request. After that, `sendRaw` turns a reply into what Discord allows: a type 4 reply becomes the edit of a deferred "thinking…" message (or, if the visibility differs, a delete + followup) and otherwise a followup; a type 7 update becomes a PATCH of `@original`; further defers are no-ops; a modal after the safeguard's defer becomes an ephemeral "That took too long. Please try again." `on_interaction` creates one helper per interaction and uses it for the error reply too (now a followup if needed). libfancy goes through the helper (`sendCommandResponse(response, helper)`), which also replaced its own deferred-edit logic. `Info.reply` checks `has_ackd` like Info's other helpers, so old-router commands keep falling back to channel messages after the ✓ exactly as before.

**3 s safeguard:** `startAutoDefer()` defers any interaction nothing has answered by min(2 s after we received it, 2.5 s after its snowflake time): type 6 (silent) for components and modals opened from a message, type 5 for commands. The handler's later reply fills it in. `has_ackd` stays false after the safeguard's defer, so handlers don't notice. A type 5 nobody filled is deleted when the handler finishes. The timer steps in < 1 s slices on the wall clock, because Discord's limit is wall-clock (and so the test harness' timer scaling leaves it alone).

Kept at the bot's handler layer (no discord.js internals), so it survives session 1's transport swap.

**Harness** (`tests/harness/fake-discord.ts`, documented in `tests/README.md`): the fake now rejects, like Discord, a second initial response (40060), an initial response more than 3 s after the interaction (10062, `interactionDeadlineMs`), and a followup or `@original` edit/delete before the initial response (10015). Each is recorded in `discord.interactionErrors`; `useBot()` fails the test if any are left. `discord.slowRoutes` delays a route's responses (cleared after each test), to make a handler slow. The whole suite passed with the stricter fake before and after the fix (it didn't reproduce the races; the new tests do).

**Tests** (`tests/scenarios/interactions.test.ts`): the fake's 40060 and 10062; a reply still in flight when the 200 ms ✓ fires is the only response (failed before: two callbacks); a button handler slower than 3 s is deferred (type 6) and then answered by an ephemeral followup (failed before: 10062); a fast handler isn't deferred.

## B. editmsg / updatemsg / viewmsgsource without Firebase

- `ip!editmsg <link>` and `ip!updatemsg <link>` (no code) reply "Press **Edit** to edit <link>" with a button (`EDITMSG|<channel>|<message>`). The button opens a modal (paragraph text input, up to 4000 characters) prefilled with the message's current content (fetched fresh). Submitting edits the message (`allowed_mentions: {parse: []}`) and answers an ephemeral "Edited!". Modals only open from an interaction, which is why a text command posts a button.
- Permission checks are the same `confirmEditable` as before (the message is the bot's; the user has Manage Messages in its channel; editable), run for the command, again for whoever presses the button, and again on submit (a hand-made submit from someone without the permission is refused).
- Too long: a message over 4000 characters gets "That message has N characters, more than the editor holds (4000)."; a submit over 2000 gets "I can't edit in more than 2000 characters (that's N)."; a deleted message gets "I can't find that message any more."
- `updatemsg <link> <code>` (a message-creator code) works as before.
- `viewmsgsource` used the same Firebase shortener; it now replies "Message source:" with the source as `source.md`.
- Removed: `shortenLink()` and the Firebase API key, `firebasedynamiclinks.googleapis.com` from the test stub hosts (a request would now fail the test), the Google line in the privacy policy (`src/commands/help.ts`). Modal submits are routed by custom_id prefix through a new `nr.gmodalhandler` (null-prototype, like `ginteractionhandler`).
- Tests (`tests/scenarios/message-tools.test.ts`): the shortener tests are replaced by: button → modal prefilled → submit edits (and nothing goes to an outside host), updatemsg without a code, refusals for others' messages / no Manage Messages, the button and submit checking the clicker, > 2000 on submit, > 4000 in the message, deleted message, viewmsgsource's file.

## C. Pings an admin couldn't send

- New in `src/mentions.ts`: `mentionsSetterCanSend(text, member)` decides at set time: with Mention Everyone, everything the text mentions; without, the users it mentions and the roles that are mentionable. Stored next to the text: `ticket.main.pingMentions`, `ticket.main.joinmsgMentions`, `events.userJoin/userLeave.mentions`, `channeloptions[ch].pinBottomMentions` (all inside existing JSON columns; no migration). Sends use exactly that, plus the member for `{Mention}` / the ticket creator.
- Ticket ping/welcome warn when a mentioned role won't be pinged ("<@&…> isn't mentionable and you don't have permission to MENTION_EVERYONE, so it won't be pinged.").
- **Configs without the stored field** (everything the old bot stored) keep pinging what they mention, as before: the ticket-ping test for the old config shapes ("the ticket ping notifies what it mentions, for configs the old bot stored") is unchanged and passes, and a new welcome test seeds an old `events` row. I didn't restrict old configs to mentionable roles: that test's roles are pinged whether or not they're mentionable, and its meaning is that old configs keep working. Re-setting a ping/welcome stores the decision.
- **Also found:** welcome/goodbye/pinbottom strip all mentions at set time unless the setter has Mention Everyone, but the strip ran once, so nesting got through: `@@everyoneeveryone` left `@everyone`, `<<@1>@&role>` left a role mention, and the bot then pinged them. `stripMentions` now repeats until nothing changes, and the stored decision (empty for such a setter) would block the ping anyway.
- Deliberate test diffs: `ticket info` shows `joinmsgMentions`; the mod-sets-ticket-ping test gets the new warning (and is renamed).
- New tests: tickets (an admin without Mention Everyone: header and ping allow users + mentionable roles only, though the bot has Mention Everyone; the same text set by the owner allows both roles), welcome/goodbye and pinbottom (nested mentions don't ping), welcome old config. The fake's roles got `mentionable` (`guild.setRoleMentionable()`).

## D. sendmsg in a modal; message-creator codes removed

Owner decision after A–C: drop the pfg.pw message creator's codes (`s.pfg.pw`, a Firebase Dynamic Links domain) entirely.

- `ip!sendmsg` replies "Press **Write** to write your message; I'll send it in this channel." with a **Write** button. It opens a modal with one paragraph input of up to 2000 characters (one message; the owner preferred one box over the earlier 5 × 4000 with splitting). Submitting sends it in the channel the button is in, then an ephemeral "Sent!". Over 2000 (only by a hand-made submit) is refused.
- Permission: Manage Messages in the channel (the command's `manage_messages_thischannel`), checked for the command, the button and the submit.
- Mentions: as before, sendmsg never pings (`Info.msgopts`, `parse: []`). The old code flow didn't ping either, so I kept that rather than deciding from the submitter's permissions; turning pings on would be a new feature.
- `sendmsg <code>` and `updatemsg <link> <code>` answer "Message-creator codes are no longer supported." and offer the Write / Edit button. `updatemsg <link>` is the same as `editmsg`.
- Removed: `getMsgFrom` and the `s.pfg.pw` fetch, `postmsg` (the code answer to a long-text prompt; nothing prompts for one any more, long text already uses modals) and the `longtext` request kind, the `s.pfg.pw` stub host, the messagecreator links in help text. The privacy policy didn't mention either. Owner decision: no top-level `/sendmsg`; see E.
- Harness: `submitModal` also takes an array, for modals with several inputs.
- Tests (`message-tools.test.ts`): button → modal → send without pings; more than 2000 characters refused; permission denied at the command, the button and a hand-made submit; a leftover code gets the "no longer supported" reply (sendmsg and updatemsg), with no outside request. `misc.test.ts`: postmsg is gone.

## E. /msgs send | edit | source

Owner decision: the message tools as subcommands of the existing `/msgs` group (it already holds user_join, user_leave and pinbottom), so they take no top-level slots (still 11 + 1 context menu, far under 100; `/msgs` has 6 of 25 subcommands).

- `/msgs send` opens the Write modal directly; `/msgs edit message_link:` opens the prefilled Edit modal; `/msgs source message_link:` answers privately with `source.md`.
- They route to the text commands (`sendmsg`, `editmsg`, `viewmsgsource`), so the permission checks, the message-link parsing and its errors are the same; those commands are marked `slash_do_not_interact` so the router's 200 ms ✓ doesn't take the first response that the modal needs, and they answer the interaction themselves when run from a slash command. Help shows the slash forms (e.g. the usage error says `/msgs edit message_link:<message link>`). Slash descriptions are plain text (boot snapshot).
- Tests: send opens the modal and the submit sends; send without Manage Messages; edit opens the prefilled modal; edit with a bad link, someone else's message, or no Manage Messages; source's private file.

## F. The right-click menu

One message context-menu command, **interpunct**. Discord's docs give the name regex (no `·`) only for slash command names and say message command names may have mixed case and spaces, without saying which characters are allowed, so `·` was uncertain and I used `interpunct`.

- Right-click → Apps → interpunct answers privately "What do you want to do with <link>?" with a button per action that applies to that message and user: **Edit** (the bot's own message, editable, and the user has Manage Messages there: the editmsg check) and **View source** (the user can read the channel's history). If none applies: "There's nothing I can do with this message."
- A button (`MSGACT|<action>|<channel>|<message>`) fetches the message fresh and runs the action, which re-checks its permissions with the same messages as the commands: Edit opens the prefilled modal (whose submit checks again), View source answers with the private file.
- `src/messageActions.ts` holds the registry; a future right-click feature is one `registerMessageAction({id, label, offer, run})`. The commented-out "View Source"/"Edit Message" stubs in `SlashCommandManager.ts` are gone. The fun help page mentions the menu.
- Harness: `discord.messageCommand(message, user, name)`.
- Tests: exactly one message command is registered; on the bot's message: Edit + View source, Edit → modal → submit edits; on someone else's message, or without Manage Messages: only View source, and it sends the file; Manage Messages removed between the menu and the button: refused.

## How it was tested

`npm test` (SQLite; 361 tests at the last push), `npm run lint` (eslint, 0 warnings, + typecheck), `npm run knip`, `npm run docs:gen` (no website drift) after each rebase. The new tests were run against the code before each fix to check they fail there. Not run here: the suite on Postgres (`TEST_PG_URL`; no Postgres in this container; CI runs it), Nix checks (nothing Nix changed).

## Left / notes

- `ticket.main.messages` (self-assign/double-join texts) have no setter command; they keep the old "ping what it mentions".
- A context-menu "Edit message" command could open the modal in one step; not added (it would add a global command).

## Other sessions' areas touched

- `tests/harness/fake-discord.ts` / `tests/harness/bot.ts` (shared): the interaction checks, `slowRoutes`, role `mentionable`. Session 1's edge test was adapted to the stricter fake on their side.
- `src/fancy/fancylib.ts` (libfancy): its interaction responses now go through `InteractionHelper`.

## Owner actions

None. Nothing needs deploying beyond the normal deploy; no secrets, config or migrations.
