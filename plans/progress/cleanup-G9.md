# G9: welcome, pinbottom and the message tools on the framework

_Branch `claude/cleanup-G9`. Port group G9 of `plans/framework.md` §3.3: all of `/msgs`, the text commands `messages …`, `pinbottom`, `sendmsg`, `editmsg`, `updatemsg` and `viewmsgsource`, the `SENDMSG`/`EDITMSG`/`MSGACT` prefixes and modals, the "interpunct" message context menu, the welcome and goodbye member events and pinbottom's message hook._

## What moved

| from                                                                                | to                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/commands/welcome.ts`, `src/events/welcome.ts`, `src/slash/msgs.ts` (part)      | `src/bot/features/welcome/`: `messages set\|remove welcome\|goodbye` (slash `/msgs user_join\|user_leave set\|off`), the text aliases `settings events welcome\|goodbye`, the welcome and goodbye messages on the new member hooks, the `/help/messages` page (`docsPages`) |
| `src/commands/pinbottom.ts`, `pinbottomHooks` in `unported.ts`                      | `src/bot/features/pinbottom/`: `pinbottom` (`/msgs pinbottom`) and its repost on the message hook, at the same place in the feature list (after the ticket transcripts)                                                                                                     |
| `src/commands/fun/msgtools.ts`, `src/messageActions.ts`, `src/slash/msgs.ts` (part) | `src/bot/features/msgtools/`: `sendmsg` (`/msgs send`), `editmsg` (`/msgs edit`), `updatemsg`, `viewmsgsource` (`/msgs source`), the `SENDMSG` and `EDITMSG` routes and modals, and the menu's Edit and View source as `messageActions`                                     |
| `settings …` notices in `src/commands/removed.ts`                                   | the channels feature's `removedCommands` (same texts). `src/commands/removed.ts` is deleted: G11 removed its last lines (the log aliases).                                                                                                                                  |

1,009 lines in the three features replace about 1,080 in the old files, plus their router, SCM and context-menu registrations. `/msgs` is one top-level name over three features (welcome, pinbottom, msgtools, listed in that order so the subcommands keep theirs); the registered payload is unchanged apart from the docs commit's descriptions.

## Commits

| commit                                                                        | what                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tests: pin … before their port                                                | slash forms of welcome/goodbye/pinbottom (with warnings), goodbye's warnings, non-text channels, DMs, the manage-bot role, a deleted welcome channel, the `/msgs` and `interpunct` registrations, editmsg/viewmsgsource link errors, malformed `EDITMSG`/`MSGACT` ids, the menu's edge cases, sendmsg's empty message, usage counters; new `tests/scenarios/pinbottom.test.ts`; two `KNOWN BUG` tests |
| Tests: an edit by editmsg changes only the text; pin the message tools in DMs | two more pins found while porting                                                                                                                                                                                                                                                                                                                                                                     |
| Framework: … (7 commits)                                                      | below                                                                                                                                                                                                                                                                                                                                                                                                 |
| Welcome, pinbottom and the message tools onto the framework                   | the port, the old code deleted; behaviour changes named in the message (below)                                                                                                                                                                                                                                                                                                                        |
| Database: keep the welcome and goodbye settings in the guild cache            | so a join still loads the guild row once (below); removes the uncalled `Database.addError`                                                                                                                                                                                                                                                                                                            |
| Fix: an empty welcome or goodbye message is refused                           | KNOWN BUG → fixed                                                                                                                                                                                                                                                                                                                                                                                     |
| Fix: setting pinbottom again replaces the old copy                            | KNOWN BUG → fixed                                                                                                                                                                                                                                                                                                                                                                                     |
| Docs: … from plans/docs-content.md                                            | summaries, descriptions, usage, arguments, examples, common problems; `/help/messages` rewritten                                                                                                                                                                                                                                                                                                      |
| /help/messages is the welcome feature's docs page                             | the page moves to `docsPages` (G11's)                                                                                                                                                                                                                                                                                                                                                                 |
| plans/framework.md                                                            | G9's additions; also repairs control characters and duplicated paragraphs a merge left in §2.4 and §2.7                                                                                                                                                                                                                                                                                               |
| two merges of `main` (G8, then G11)                                           | conflicts in the framework files (both sides kept) and in tests that combine G11's new `/arg` pages with this branch's usage lines                                                                                                                                                                                                                                                                    |

## Behaviour changes

Each is named in the commit that makes it, with the test expectations it changes.

1. **Slash answers after a warning** (port commit): on slash, the old router's warning was the interaction reply and the answer after it (`Welcome message set…`, `Success!`, or an error) went to the channel as a message mentioning the user. Now the answer is a followup of the interaction (public, as the warning is).
2. **Buttons carry the framework's position prefix** (port commit): the Write, Edit and menu buttons posted from now on have `#0#SENDMSG`, `#0#EDITMSG|…`, `#n#MSGACT|…`. Buttons already in servers (no prefix) work as before (dispatch strips a prefix if there is one; a scenario test still presses an unprefixed `EDITMSG|…`).
3. **editmsg's edit** sends `allowed_mentions` with empty `users` and `roles` next to `parse: []` (still no pings). The edit still sends only content and mentions, so embeds and buttons stay (pinned).
4. **An empty welcome or goodbye message is refused** (fix commit): "The message is empty. To stop posting one, use `ip!messages remove welcome`." (the slash form names `/msgs user_join off`). Before, it was stored and could never be posted.
5. **pinbottom no longer posts when it's set** (fix commit): setting it in a channel that already had one posted the old text at once and then forgot that copy. Now nothing is posted until the next message, which posts the new text and deletes the old copy (the copy posted last stays known). Stopping (no message) posts nothing and leaves the last copy. The "I don't have permission to send messages in #channel :(" answer is gone with the post that caused it; the channel check before it already refuses a channel the bot can't post in.
6. **Docs** (docs commit): the `/msgs` subcommand and option descriptions are now the docs-content summaries and argument texts (one re-post of `/msgs` on deploy); usage lines in argument errors changed with the usage (`messages set welcome <channel> <message>`, `pinbottom <channel> [message]`).

Not visible in tests: viewmsgsource fetches the message once (it fetched it twice); pinbottom deletes its previous copy with one DELETE (it fetched it first); discord.js's `message.editable` check is gone (the fetch already needs the bot to see the channel); with unknown guild state, sendmsg's Manage Messages check denies (the framework's rule) where the old one allowed; the menu's "nothing" reply sends `components: []`; usage results now count permission denials of `SENDMSG` as `denied`.

## Bugs fixed

- **KNOWN BUG: an empty welcome message is stored** (found while pinning; listed as a product issue in `plans/docs-content.md`): fixed, change 4.
- **KNOWN BUG: setting pinbottom again posts the old text and orphans that copy** (found while pinning): fixed, change 5.
- **Known bug 22** (`Database.addError` is a no-op): the welcome code was its last caller; the port doesn't call it, and the method is removed (`src/Database.ts`, D1's file).
- **Permissions on modal submit**: `SENDMSG` declares `requires` (Manage Messages here), which the framework checks on the button and again on the submit; `EDITMSG` checks the message's author and the user's Manage Messages in the message's channel on the button and again on the submit; the menu's buttons fetch the message and check again. All pinned (a hand-made submit by a member without the permission is refused, and a permission removed between the menu and its button is refused).

## Framework changes

Each additive, in its own commit, with unit tests; `plans/framework.md` updated.

- **`withWarnings(warnings, response)`** (`response.ts`, `text.ts`, `interactions.ts`): warnings before an answer, each its own message with the warning marker (Info.warn, then the answer). Text: a reply each (⚠ reaction when alerting); interactions: the warnings are the first answers, the answer a followup.
- **Member hooks; hooks get a ctx** (`events.ts`, `framework.ts`): `events.memberAdd(raw, ctx)` and `events.memberRemove(raw, ctx)` run every feature's hook in feature-list order (index.ts, after autoban on a join). Message hooks get a `BackgroundCtx` for the message's guild (none in a DM); the dispatcher runs them through `framework.messageHooks`.
- **Facade** (`context.ts`, `runtime.ts`, `testing.ts`): `fetchMessage` (undefined for Unknown Channel/Message and Missing Access), `editText` (content and mentions only), `deleteMessages` (G8's shape; one copy after the merge). `testCtx({ fetchable })`.
- **Arguments that resolve after parsing; `arg.message`** (`args.ts`, `command.ts`): `Arg<T, P>` with an optional `resolve(parsed, ctx)`, run by `runCommand` after all arguments parse. `arg.message()` checks a link against this server and its channels as argumentparser.ts did (same texts), then fetches it.
- **`arg.textOnly(kind)`**: an argument only the text command takes (sendmsg's ignored old code); not in the slash payload.
- **A modal field's `key`** sets its custom_id (the tools keep `value`).
- **The message context menu** (`menu.ts`, `feature.ts`, `interactions.ts`, `framework.ts`, SCM's sync loop): `Feature.messageActions`, `messageAction({ id, label, offer, run })`; the framework owns "interpunct" and `MSGACT`, with the old menu's texts, the ViewChannel check and usage names.
- **Stored texts' pings** (`mentions.ts`): `setterMentions`, `hasMentionEveryone`, `textWithMentions` (G5's ticket texts can use them too).
- **`GuildLookup.systemChannel`**, and `CommandDocs` exported.

## Files outside G9's scope

- `index.ts`: member hooks wired (`framework.memberAdded/memberRemoved`); `displayName` for autoban inlined (it was in `src/events/welcome.ts`); the `removed.ts` import gone.
- `src/dispatcher.ts` (B3's): one line, message hooks through `framework.messageHooks`.
- `src/SlashCommandManager.ts`: `/msgs` and the context-menu entry removed; framework message commands added to the sync loop.
- `src/Database.ts` (D1's): `events` in the process-wide cache (written through, like `channeloptions`), so a join loads the row once now that the welcome message doesn't share autoban's instance; `addError` removed.
- `src/events/autoban.ts`, `src/bot/features/autoban/storage.ts` (G7's): comments about the shared instance.
- `src/bot/features/channels/removed.ts` (G8's): the `settings …` notices; header comment.
- `src/commands/removed.ts` (G8's): deleted after the G11 merge (nothing left).
- `src/commands/channelmanagement.ts`, `src/commands/fun.ts`, `src/bot/features/unported.ts`, `src/bot/features/index.ts`: imports and list entries.
- Tests: `usage.test.ts` (one new test), `dispatcher.test.ts`, `framework.test.ts` (usage lines), boot/registration snapshots.
- `plans/framework.md`: the merge repair in §2.4/§2.7 (main repaired other lines of the same merge in parallel; both kept).

## Follow-ups found

- `/help/fun`'s Messages section is G10's page: docs-content asks for the line "Right-click (or tap and hold) a message, then Apps → interpunct, to edit one of {Interpunct}'s messages or view a message's source." under sendmsg/editmsg/viewmsgsource.
- `updatemsg` stays its own command (docs-content suggests an alias of editmsg): it takes the ignored code after the link, which editmsg would refuse as extra words.
- Error texts kept as they were: "permisison" (framework-wide), "Read Messages + Read Message History … source..", "MENTION_EVERYONE", "Cannot send messages in a 2 channel" (a number). Rewording them is a UX change for later.
- Welcome and goodbye failures are still silent (a deleted or non-text channel, lost permissions): with `addError` gone, a notice to the server or an error report would be the place.
- `{Name}` still differs between join (nickname first) and leave (global name or username); `viewmsgsource`'s text form posts the source publicly (product questions in docs-content).
- `ctx.discord.edit` with a `Msg` that has no `rows` sends `components: []`, which removes a message's buttons; editmsg uses the new `editText`. A port editing someone's message with `edit` should know.
- The `/msgs user_join` and `user_leave` group descriptions ("Set/remove join message") have no docs-content entry; left as they are.

## Checks

At `099c105` (after merging `main` with G8 and G11):

- `npm test` on SQLite: 78 files, 778 passed, 1 skipped.
- `TEST_PG_URL=… INTERPUNCT_CACHE_SWEEP_S=1 INTERPUNCT_CACHE_ACTIVE_S=1 npm test` on a local Postgres 16: 78 files, 779 passed.
- `npm run lint`, `npm run knip`, `npm run format:check`: clean. Each commit passed lint, knip and format; the full suite ran on the commits that change behaviour or wiring and after each merge.
