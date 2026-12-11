# UX style guide

How inter·punct's replies, buttons, menus and panels look and read in Discord. `plans/docs-style.md` is its counterpart for docs text; where both apply (an error reply is also an error page), both apply.

Status: **draft for the owner's approval** (UX phase 0, 2026-12-11). Nothing here applies to a command until its phase 2 task changes it. The samples (`npm run demo -- --ux-samples`, see "Samples" at the end) show four commands in this style.

Each rule has an id (**M1**, **T3**, …) so a review can name it. A rule says what to do; the examples show a good and a bad reply. "Today" quotes the bot as it is (`plans/progress/ux-phase0.md` has the full survey).

## 1. Message anatomy

### When a message is v1 or v2

- **M1.** A short answer is a **v1 message**: text only, one to three lines, no components. Results, errors, warnings and information are short answers. v1 text shows in notifications, search and reply previews, and it costs nothing on mobile.
- **M2.** A message with **structure** is a **components v2 message** (a layout): a list, a panel, a help page, a game board, a confirmation, anything with buttons or a select and more than one line of text. Build it with `layout()` (`src/bot/framework/layout.ts`).
- **M3.** A v2 message has **one container** that holds everything, except a game board that is only a grid of buttons (it can be rows at the top level). Two containers only when the message really has two parts that the user reads apart (for example, a ticket panel and its staff controls).
- **M4.** In the container, in this order:
    1. a **heading**: one text display, bold, sentence case, with a short count or state after a `·` if it helps: `**Autodelete rules** · 12 rules`;
    2. the **body**: text displays (one per paragraph or list), or sections when each item has its own button;
    3. a **separator** (divider) before the footer, only when there is a footer;
    4. the **footer**: the next step, with slash command mentions (section 5);
    5. the **rows** of buttons or a select, last.
- **M5.** Small print (a hint, "Picks stay hidden until …") uses Discord's subtext, `-# text`, never italics or a code block.
- **M6.** **Accent colours: none**, with one exception: a destructive confirmation (section 7) uses Discord's red, `0xDA373C`. The text always says the same thing as the colour (A2). Embeds keep the colours they have until their phase 2 task moves them to v2.
- **M7.** A **section** (text beside a button) is for a list where each item has one action ("Remove" beside each rule). A section's button is the item's action, not navigation.
- **M8.** Images and thumbnails always have alt text (`description`) that says what the image shows.

### Buttons and selects

- **M9.** A row has **at most 5 buttons** (Discord's limit) and **at most 3 buttons with text labels** (on a phone, more than three labels wrap or cut off). A game grid can use 5 per row.
- **M10.** A select is alone in its row (Discord's rule). A message has at most one select unless the selects are steps of one form.
- **M11.** The order in a row: the main action first (left), then other actions, then Cancel or Close last (right). Navigation is Previous, the page, Next.
- **M12.** Styles: **primary** (blurple) for the one main action, if there is one; **danger** (red) only for an action that deletes or removes; **success** (green) only in games for "join" or "ready"; **secondary** (grey) for everything else. A row has at most one primary button.

### v1 → v2 upgrade (messages already posted)

The owner's decision (B4, 2026-12-11): messages are v2-ready, and messages posted before a feature changes style keep working. The framework does the mechanics (`plans/framework.md` 2.16); a feature must not depend on a message's history.

- **M13.** When a phase 2 task changes a message with buttons from v1 to v2, the next update of an old message **upgrades it in place**: an element's `render`, or a route's `update`, returns the layout, and the framework clears the old content and embeds. There is no second code path for old messages.
- **M14.** A v2 message never goes back to v1. A route or element that can be pressed on a v2 message always answers with a layout (the framework throws otherwise).
- **M15.** Each phase 2 task that moves a message with components to v2 adds a test: post the message as today's code posts it (or press an old custom_id), press a button, and check that the message is now the layout and the press did its work. `tests/scenarios/element-stale.test.ts` and `framework-discord.test.ts` show how.
- **M16.** Messages without components that are already posted are never edited only to restyle them.
- **M17.** Before the first v2 upgrade of a message that has a poll or attachments, fix the B4 follow-ups (`poll: null`, kept attachments: `plans/cleanup.md`).

## 2. Tone and wording

The wording rules of `plans/docs-style.md` (voice, STE sentences, Discord's names, US spelling, one name for one thing) apply to every reply. These add to them.

- **T1.** In replies the bot says **"I"**: "I need the Manage Messages permission in this channel." In docs and on the website it is **inter·punct** (`{Interpunct}`). Never "the bot", "Interpunct Bot", "interpunct" or "ip".
- **T2.** Say **server**, **channel**, **member**, **message** — not guild, interaction, user ID, snowflake, custom_id, component, embed or DB.
- **T3.** Sentences: sentence case, a period at the end, at most about 25 words. One idea per sentence. No "!" except in a game's result. No "Success!", "Uh oh!", "Error:", "Oops", ":(", "Please".
- **T4.** **Success** says the result as a fact, present tense, and what to try next if there is something: "The prefix is now `!`. Try it: `!help`" — not "Success! Prefix changed." or "✓".
- **T5.** **Error** says what went wrong, then what to do (section 3).
- **T6.** **Warning** says what was done, what may be a problem, and what to do about it: "I saved the welcome message, but I can't send messages in #welcome. Give my role Send Messages there."
- **T7.** **Information** (a current setting, an empty list, help) has no marker: "The prefix for text commands on this server is `ip!`."
- **T8.** User text (names, prefixes, a rule's text) is shown as it is, in code style when it could be mistaken for the bot's words: "The prefix is now `!`." A name the user can click (a channel, role or member) is a mention, which never pings (section 8, A6).
- **T9.** Numbers: digits; a plural only when the number is not 1 ("1 message", "2 messages"); times as Discord timestamps (`<t:…:R>`) when they are moments, as "5 minutes" when they are lengths; never raw milliseconds.
- **T10.** Names of things in the bot are the docs' names: "autodelete rule", "panel", "quickrank", "ticket". A command is named by its slash form or mention (section 5).

### Markers

- **T11.** The three markers are `{Emoji|success}`, `{Emoji|failure}`, `{Emoji|warning}` (the framework's `tone`, `MARKERS` in `src/bot/framework/errors.ts`). A reply has at most one marker, at its start. Use the `tone` option, not a hand-written emoji id.
- **T12.** Success gets the success marker; an error the failure marker; a warning the warning marker; information none. No ✓, ×, ❌, ✅, :x: or `<:info:…>` written by hand: the framework falls back to ✅ ⚠ ❌ itself when it can't use the custom emoji.
- **T13.** Other emoji: only where they help someone find a thing at a glance (a button's icon beside its label, a game's pieces), never instead of words, never more than one per label.

Good: `{Emoji|success} The prefix is now \`!\`. Try it: \`!help\``Bad:`✓ Set.`·`Success! Ticket welcome message set.`·`<:success:…> Given`

## 3. Errors

- **E1.** Every error says **what went wrong** and **what to do next**, in that order, in one or two sentences. If the user can do nothing, say who can ("Ask a server admin to …").
    - Good: "I can't find rule 7. To see the rules and their numbers, use </autodelete list:…>."
    - Bad: "Could not find rule 7?" · "Autodelete rule not found?"
- **E2.** **Permission errors name the permission**, in bold, as Discord's settings spell it, and say where it is needed:
    - the member: "You need the **Manage Server** permission or the @Bot Managers role to change the prefix."
    - the bot: "I need the **Manage Messages** permission in this channel to delete messages. Give it to my role in the channel's permissions, then try again."
    - Bad: "You need permisison to \`Manage Messages\` to use this command" (typo, code style, no "where", "this command").
- **E3.** A permission error names the action ("to delete messages"), not "this command".
- **E4.** **Usage errors show the right usage** with one example:
    - text: "Give the number of messages to delete, from 1 to 100. For example: `ip!purge 25`"
    - slash (Discord checks types, so these are value errors): "Give the number of messages to delete, from 1 to 100. For example: </purge:…> with `count: 25`"
    - Bad: "error in argument [x]: x" · "Message limit must be positive."
- **E5.** **Internal errors** (an exception, a failed Discord call that isn't a permission): "Something went wrong on my side, and I couldn't finish that. Try again in a minute. If it happens again, tell the support server this code: `k3x9q1`." with the support link. The same text on text and slash commands; slash replies get the code too (today they don't). Internal errors show even when the server has hidden command errors, because the code is the only way to find the report.
- **E6.** An error that a member caused by **pressing something** (a stale button, someone else's game) answers privately and changes nothing (section 6).
- **E7.** **Docs links**: an error links one docs page only when the fix takes more than the two sentences E1 allows (a role order problem, a channel's overwrites). The link is a masked link with no preview at the end: `[How to fix this](<https://interpunct.info/errors/…>)`. Never a bare URL, never more than one, never "Error Details:".
- **E8.** Errors are private wherever Discord allows (section 4). On text commands they follow the server's `commandErrors` setting, except internal errors (E5).

## 4. Visibility

| answer                                                                                      | slash command | text command      | button / select press                  |
| ------------------------------------------------------------------------------------------- | ------------- | ----------------- | -------------------------------------- |
| errors, denials, usage                                                                      | private       | public reply (E8) | private                                |
| a setting changed, a list or view of settings, help                                         | private       | public reply      | update in place                        |
| a destructive confirmation                                                                  | private       | public reply (V4) | —                                      |
| something for the channel (a game, a panel, a quote, a poll, a posted message)              | public        | public            | update in place                        |
| a result others should know about (messages purged, a ticket closed, a member given a rank) | public        | public            | update in place, or a public follow-up |
| an answer only for the presser ("not your turn", "you already picked")                      | —             | —                 | private                                |

- **V1.** **Slash: private unless others need it.** Private answers keep admin work out of the channel. A slash command that posts something for the channel doesn't also answer "✓": it answers with the thing itself, or, when the thing is posted on its own, with a private line that says where ("I posted the panel in #roles.").
- **V2.** **Text commands can't be private.** They answer with a public reply that starts with the author's mention (the framework does this). Never DM an answer instead.
- **V3.** **A press updates the message it was on** when the press changes what the message shows (a game move, a page, a confirmation's answer). A press that changes nothing for others answers privately. A press never posts a new public message, except where a feature posts into a channel on purpose (a ticket's "closed" notice).
- **V4.** A confirmation on a text command is public (there is no other way), so only the member who asked can answer it (section 7).
- **V5.** An answer that will be private must be private from the first response: defer with `visibility: "private"`, not a public "thinking…" that becomes private (the framework replaces it, which flashes).

## 5. Slash first, and naming other commands

- **S1.** **Never tell a slash user to type `ip!`.** On slash commands and presses, name other commands by their slash form.
- **S2.** On a **text command**, name a command by its **text form with the server's prefix** (`ip!autodelete remove 3`, or `!autodelete remove 3`) when it has one; the user is typing commands. A command with no text form gets its slash mention. (This is open question 2 in the report.)
- **S3.** Code that names a command uses one helper that picks the form for the surface (the samples' `commandRef` in `src/bot/features/uxsamples/style.ts`; phase 2 moves it into the framework), or `{Command|…}` in docs markup. Never a hard-coded `ip!` or `/`.
- **S4.** A reply that names a command's options writes them as Discord shows them: `count: 25`.

### Slash command mentions

Discord shows `</name sub:id>` as the command, clickable; a click puts it in the message box. The framework has them (opt-in):

- `slashMention("autodelete remove")` (`src/bot/framework/markup.ts`) gives a `Text`;
- `{SlashMention|autodelete remove}` in docs markup (`src/docs/dg.ts`): a mention in Discord; on the website the command in code style, linked to its page;
- every bot process reads the command ids at startup from the registered commands (`src/lib/slashMentions.ts`, `SlashCommandManager.ts`); the development and production bots have their own ids;
- without a known id it is `` `/autodelete remove` `` in code style, so a reply never breaks.

- **S5.** Use a mention where the reader's next step is another command:
    - an error that points to another command ("To see the numbers, use </autodelete list:…>");
    - a success or empty state that suggests the next step ("To add a rule, use </autodelete add channel:…>");
    - help, onboarding and guide replies;
    - a stale or someone-else's press ("To start your own, use </play rock_paper_scissors:…>").
- **S6.** Don't use a mention:
    - in a public game board or panel that every member sees, except to say how to start your own;
    - in usage lines with arguments (a mention can't hold options: write the mention, then the options as in S4);
    - in slash command or option descriptions (Discord shows them as plain text: `/name`);
    - more than three times in one message (each is a big pill on mobile);
    - on text commands for commands that have a text form (S2).
- **S7.** The mention names a subcommand when there is one (`</autodelete remove:…>`), never only the group (`</autodelete:…>`), which Discord can't fill in.

## 6. Interactive elements

- **I1.** **Button labels are verbs** (or verb + object), sentence case, at most 20 characters: "Delete 25 messages", "Join game", "Cancel", "Next". A label that is a state ("Ready", "Not ready") is not a button. A game cell may be its piece (emoji only) when the message says what the grid is.
- **I2.** An **icon** (one emoji) may go before a label. An emoji-only button is only for a game cell or the arrows of a game's controls, and the message text explains them.
- **I3.** **Disabled buttons** show an action that exists but isn't possible now (Previous on page 1, "=" with nothing to compute). An action that won't come back is removed, not disabled. A disabled button is never used as a label to show text ("Last Save: …", "Nothing to configure."): put that text in the message.
- **I4.** **When it's over**, a message loses its buttons: a finished game shows the result and no buttons; an answered confirmation becomes its result. A game board whose cells are the result (tic-tac-toe) keeps the cells, all disabled.
- **I5.** **Someone else's press** answers privately, changes nothing, and says what that member can do instead: "This game already has two players. To start your own, use </play rock_paper_scissors:…>." · "Only @alice can answer this." Bad: "You can't do that." · "This isn't your calculator - make your own."
- **I6.** **A stale press** (an older render, a button from before a deploy) redraws the message to its current state and does nothing else (E1's redraw on stale, `plans/framework.md` 2.8). A press on something that is gone answers privately: "This game is over." / "This panel was deleted." — not "This button is no longer active." with nothing else. A press whose permission is checked again (role buttons, confirmations) answers with the E2 denial.
- **I7.** **Selects**: the placeholder is a verb phrase that says what to choose ("Choose roles to give"); option labels are nouns; an option's description says what happens, at most 50 characters. A select whose choice applies at once updates the message in place to show the choice.
- **I8.** **Modals**: the title is the action ("Edit the welcome message", at most 45 characters); each field has a label (a noun) and, if needed, a description with the format or limit. Use the B4 label components, not the deprecated action row form, in new modals. The answer to a modal submit follows section 4 as a press does.
- **I9.** Buttons stay pressable across restarts and deploys (E1). A feature never answers "Component has expired." for a message it can still draw.

## 7. Destructive actions

An action is destructive when it deletes or removes something that the user can't get back with one command: messages (purge), a ticket channel, a panel, all of a feature's settings, turning off tickets. Removing one rule or one setting that the reply repeats (so it can be added again) is not destructive.

- **D1.** A destructive action **asks first**, after every check that can fail has passed (permissions, arguments): no confirmation that then fails.
- **D2.** The confirmation is a v2 message with the red accent (M6): a bold question that says exactly what will happen, then one sentence on what is kept and "You can't undo this.", then a row: **the action as the danger button** ("Delete 25 messages", not "Yes" or "Confirm") and **Cancel** (secondary).
- **D3.** Only the member who asked can answer: anyone else gets "Only @name can answer this." privately (the custom_id carries the member; on slash the confirmation is private anyway). Permissions are checked again on the press.
- **D4.** It can be answered for **5 minutes**. There is no timer: a press after that updates the message to "This confirmation expired after 5 minutes, so nothing was deleted. To try again, use </purge:…>." The custom_id carries the time.
- **D5.** After an answer, the message **becomes the result** (update in place, no buttons): "Deleted 25 messages in this channel. Kept 1 pinned message." or "Canceled. Nothing was deleted."
- **D6.** A destructive action that a member does many times a day may skip the question below a limit the task sets (open question 4: purge).

## 8. Lists

- **L1.** A list is a v2 message: the heading with the count (M4), one line per item, then the footer with what to do with the items.
- **L2.** An item's line starts with what identifies it (a number, a name), in bold: `**3.** Remove messages in #memes after 1 hour`.
- **L3.** **10 items per page.** More than 10: Previous, "Page 2 of 5" (disabled, as a label) and Next. A page press reads the data again and updates the message in place; a page that no longer exists shows the last page.
- **L4.** **Empty state**: say there is nothing and how to add the first one: "This server has no autodelete rules. To delete messages in a channel after a time, use </autodelete add channel:…>." Never an empty heading.
- **L5.** **Long text** that isn't a list (a help page, a long setting) fits one message: at most 4000 characters in a v2 message, 2000 in a v1 message. Longer than that, link the docs page; never split one answer into several messages (the text framework's splitting stays only for text commands' old output).
- **L6.** A list answered privately on slash can be shared with a "Show to channel" button only where a task asks for it (not by default).

## 9. Latency

Discord waits 3 seconds for the first response; the framework defers by itself after 2 s (auto-defer).

- **W1.** An answer that comes in under a second needs nothing.
- **W2.** Work that can take more than a second (outside HTTP, many Discord calls, big database reads) **defers at once** (`defer(visibility, later)`), so the user sees "inter·punct is thinking…" immediately instead of nothing for 2 s. On text commands `defer` shows typing.
- **W3.** Work that can take more than 5 seconds **shows progress**: edit one message at most every 3 seconds with words and numbers ("Deleted 30 of 100 messages…"), not a bar of characters (A4). The result replaces the progress in the same message where possible (an interaction's original response, an element's message); a new message only when the old one is gone (purge deletes its own progress message).
- **W4.** A press updates in place (V3); its slow work defers the update (`DeferredMessageUpdate`, which the framework does after 2 s), never a new "thinking…" message.
- **W5.** Never a "Done!" message after a result: the result is the last message.

## 10. Accessibility and mobile

- **A1.** **Meaning is never in emoji or colour alone.** Every marker is followed by words that say the same; every coloured button or accent has a label or text that says it. "✅ Rock" is not "picked rock".
- **A2.** Screen readers read custom emoji by name (`:success:`) and unicode emoji by their Unicode names: an emoji may add to a sentence, never stand in for a word.
- **A3.** Labels: buttons at most 20 characters (I1), select placeholders at most 50, option labels at most 50. Discord cuts longer ones on phones.
- **A4.** No ASCII art for meaning: no progress bars of `X`, no tables drawn with spaces (they break on phones and in screen readers). Use sentences or a list.
- **A5.** Images have alt text (M8). A game that is a picture (a board image) also says the state in words.
- **A6.** Mentions in a reply never ping unless the reply is a call to act for that person (a game's turn, a ticket's staff ping); the framework's `mention({ ping })` decides.
- **A7.** Don't depend on position words that change with layout ("the button on the right"): name the button by its label.

## 11. Discord features to use

What Discord offers that makes a command easier to find, fill in and trust. Each feature has a rule (**DF1**, **DF2**, …; DF for Discord feature) and where the code uses it today. The framework's support for each is in `plans/framework.md` 2.16. A feature that is a product change (a new command, user install, threads, application emojis) waits for the owner's decision (`plans/progress/ux-phase0.md`, open questions).

- **DF1. Default member permissions.** A slash command that only admins can use is hidden from members in Discord's command picker: register it with `default_member_permissions` from its `requires` (Manage Server for `manage_bot`, Manage Messages for `manage_messages_here`, and so on). The bot still checks `requires` on every use: server admins can change these permissions in Server Settings → Integrations. The manage-bot role can't be expressed in Discord's permissions, so a command that the role also allows stays visible to everyone (`null`), or the server adds the role in Integrations (owner question 6).
  _Today:_ every command registers `default_member_permissions: null` (`src/bot/framework/slash.ts`, `menu.ts`); members see admin commands and get a denial.
- **DF2. Contexts and integration types.** A command declares where it works: `install.contexts` and `install.integrationTypes` on `command()`. A command that needs a server is offered in servers only (`contexts: ["guild"]`), so Discord doesn't show it in DMs (owner question 7). User install is a product change (owner question 8).
  _Today:_ the `install` option exists (B4); no command sets it, so every command shows in DMs and answers "× DMs not supported."
- **DF3. Autocomplete for existing things.** An option that names something the server already has in the bot (a rule, a panel, a quote list, a custom command, a reminder, a quickrank) suggests the existing ones as the user types, with a readable name: "3 · #memes after 1 hour". The handler still checks the value it gets, because autocomplete doesn't stop free text.
  _Today:_ `autodelete remove` (rules), `slowmode` and `ticket` options (durations); not panels, quote lists, custom commands, quickranks or reminders.
- **DF4. Typed options with limits and choices.** A number option has `min_value`/`max_value` (purge: 1–100), a text option `min_length`/`max_length` where there is a limit, and a fixed set of values is `choices`, not free text. Discord then refuses a wrong value before the bot sees it, so the bot's usage error (E4) is a fallback.
  _Today:_ `arg.oneOf` gives choices (settings, tickets, quickrank); `arg.number` has no minimum or maximum (`src/bot/framework/args.ts`): purge, speedrun and the debug limit check by hand. Framework work: F0.
- **DF5. Selects instead of typing.** Choosing roles, channels or users from what exists is a role, channel or user select, not a typed name. A select that edits a setting shows the current value with `default_values`.
  _Today:_ string selects in `quickrank/ticket.ts` and `games/debug.ts`; entity selects and `default_values` only in the test feature (`fwtest/discord.ts`). Candidates: panel editor roles, welcome and ticket channels, autodelete targets.
- **DF6. Newer modal components.** New modals use labels (I8), and a choice inside a modal is a select, radio group or checkbox, not a text field the user types "yes" into; files come in through a file upload.
  _Today:_ the panel editor uses `labelled()`; radio groups, checkboxes and file uploads only in the test feature.
- **DF7. Context-menu commands.** An action on a message goes in the one message command, "interpunct" (Apps → interpunct), as a message action (`messageAction()`); an action on a member would go in a user command. No new top-level context-menu commands without the owner (Discord allows 5 of each kind).
  _Today:_ the message menu with msgtools' Edit and View source (`msgtools/index.ts`); no user commands.
- **DF8. Timestamps.** A moment is a Discord timestamp, `<t:unix:R>` (relative) or `<t:unix:f>` (date and time), which each reader sees in their own time zone (T9). Never a date written in the bot's time zone, never "in 3600 seconds".
  _Today:_ `fun/info.ts`, `fun/remindme.ts`, `fun/simple.ts`; the panel editor's "N ms ago" and ticket texts don't.
- **DF9. Silent and suppressed embeds.** A message that informs but needs no attention now (an autodelete or log notice, a reminder in a busy channel, a bulk notice) is sent `silent` (no notification; pings still show). A reply with a link that isn't the point has the link in `<…>` or the message sent with suppressed embeds.
  _Today:_ `silent` exists on `Msg` and layouts; no feature uses it. Suppress-embeds isn't on `Msg` yet (framework work: F0); links are wrapped in `<…>` by hand.
- **DF10. Application emojis.** The markers and any other custom emoji the bot shows are the application's own emojis, which work in every server and in interaction replies whatever @everyone's Use External Emojis says (owner question 5).
  _Today:_ the markers are the support server's emojis (`MARKERS` in `src/bot/framework/errors.ts`, `src/docs/dg.ts`), with unicode fallbacks only on text commands.
- **DF11. Components v2 media.** An image that is part of the answer (a speedrun's game cover, a panel's picture) is a thumbnail in a section or a media gallery, with alt text (M8), not an embed image.
  _Today:_ embeds only (speedrun, quote lists, ticket logs); thumbnails and galleries only in the framework (`layout.ts`).
- **DF12. Threads for tickets.** A private thread per ticket in a ticket channel would need no category, no channel limit (50 per category) and no overwrites. It is a product change (owner question 9); until then tickets stay channels.
  _Today:_ tickets are channels in a category; threads appear only as an argument error ("threads can't be used here").
- **DF13. Localization.** Command names and descriptions stay in English until there are translations; `command()`'s `localizations` is the place for them. Reply text is written so it can be translated later: whole sentences in one string, no words built from pieces.
  _Today:_ the option exists (B4); nothing uses it.
- **DF14. Link buttons to docs.** Where a reply's next step is reading a page (help, a complex error, a game's rules), a link button ("Help: tickets") can replace the masked link (E7). At most one link button per message, last in its row.
  _Today:_ game rules ("More Help", `games/gamelibgames.ts`), debug; the test feature.
- **DF15. Typing indicator.** A text command whose answer takes more than a second shows typing (`defer` on text does it, W2).
  _Today:_ `defer` on text (speedrun, quote lists), trivia and randomword.
- **DF16. Buttons instead of reactions.** New controls are buttons, never reactions to press (`plans/framework.md` 2.15). Reactions stay only where they are the content (a reaction poll someone else made) or for messages posted before the feature had buttons.
  _Today:_ reactions remain in tickets (🗑️, 📝, the invitation), quickrank (rank emojis and ✅), trivia and randomword (✅/❌ marks on answers).

## 12. Checklist for phase 2

Run this against every command, button and message of the feature. Each line names the rules it checks.

1. Does every reply say the result, error or information in plain sentences, with "I" for the bot? (T1–T10)
2. One marker at most, through `tone`, none on information? (T11–T13)
3. Does every error say what went wrong and what to do; permission errors name the permission and where; usage errors show the usage with an example? (E1–E4)
4. Are internal errors the framework's, with a code? (E5)
5. Is each answer private or public as the table says, and do presses update in place? (V1–V5)
6. No `ip!` on slash; text forms on text; one helper for command names; slash mentions where the next step is another command, at most three? (S1–S7)
7. v1 for short answers, v2 with one container for structure; heading, body, footer, rows in order; no accent but the destructive red? (M1–M8)
8. Rows: at most 3 labelled buttons, Cancel last, one primary, danger only for deleting? (M9–M12)
9. If a message with buttons moved to v2: does an old message upgrade on its next press, with a test? (M13–M17)
10. Button labels: verbs, at most 20 characters; disabled only for "not now"; finished messages lose their buttons? (I1–I4)
11. Someone else's press and stale presses: private, nothing changed, what to do instead; redraw on stale? (I5, I6)
12. Selects and modals: placeholders, labels, titles? (I7, I8)
13. Destructive actions: ask after the checks, red accent, action-named danger button, only the asker, 5 minutes, becomes the result? (D1–D5)
14. Lists: count in the heading, 10 per page, an empty state that says how to add one? (L1–L5)
15. Anything over a second defers at once; over 5 seconds shows progress in words? (W1–W5)
16. No meaning only in emoji or colour; labels short; no ASCII art; alt text; no unneeded pings? (A1–A7)
17. Discord features: admin commands hidden from members, server-only contexts, autocomplete for existing things, typed options with limits, selects with defaults, timestamps, silent notices, buttons not reactions? (DF1–DF16)
18. Docs text follows `plans/docs-style.md`, and the docs examples show the new replies (recorded examples where possible).

## Samples

Four commands in this style, behind `INTERPUNCT_UX_SAMPLES=1` (`src/bot/features/uxsamples/`): only the demo and the samples' tests set it, so the bot's behaviour on `main` doesn't change.

| sample                      | shows                                                                                 | flow                      |
| --------------------------- | ------------------------------------------------------------------------------------- | ------------------------- |
| `set prefix`                | a setting: E2 denial, T7 information, T4 success, private on slash, a mention (S5)    | `ux-settings.json`        |
| `purge`                     | a destructive action: E4 usage, D1–D5 confirmation, I5 someone else's press           | `ux-purge.json`           |
| `autodelete list`           | a list: L1–L4, pagination by page buttons, S2 text forms vs slash mentions            | `ux-autodelete-list.json` |
| `/play rock_paper_scissors` | a game: M2–M5 board, I1 labels, I4 finished, I5 presses that can't count, A1 in words | `ux-rps.json`             |

```bash
npm ci
npm run demo -- --ux-samples --flow ux-purge
```

Then open <http://127.0.0.1:4321/>: the left side is the bot as it is, the right side the samples. Pick another `ux-…` flow on the right of the page, and use **Play** or **Next step**.
