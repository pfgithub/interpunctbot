# UX style guide

How inter·punct's replies, buttons, menus and panels look and read in Discord. `plans/docs-style.md` is its counterpart for docs text; where both apply (an error reply is also an error page), both apply.

Status: **draft; the owner answered the phase 0 questions on 2026-12-11** (below); the guide as a whole is still pending approval after the owner captures Discord's real styles (`ip!styles`, `demo/README.md`, "Matching Discord's styling"). Nothing here applies to a command until its phase 2 task changes it. The samples (`npm run demo -- --ux-samples`, see "Samples" at the end) show four commands in this style.

### Owner decisions (2026-12-11)

1. Admin answers on slash are private (V1): **yes**.
2. Naming other commands: **match what the user did** (S2: text form on text commands, slash mention on slash).
3. Purge: **no confirmation by default**; it asks **once**, with a "Don't ask me again for 30 days" checkbox (D6). A common use is `purge 100` ten times in a row; a question every time is a regression.
4. Internal errors show with their code even where the server hides command errors (E5, E8): the orchestrator's call, **yes**. Usage-track the hidden-errors setting: how many servers hide errors and how often an error is hidden, so the owner can decide whether to keep the setting.
5. Application emojis: **yes, every emoji the bot uses** (markers, `config/emojis`, games). A script downloads them from the CDN and uploads them to each application (planned: UX-E in `plans/roadmap.md`).
6. Hide admin commands with `default_member_permissions`: **yes** (DF1). The bot manager role can't be expressed in it (below); usage-track it (how many servers set the role, how many commands run only because of it) so the owner can decide whether to keep the feature.
7. `contexts: ["guild"]` for server-only commands: **yes**.
8. User install: deferred; when it comes, **start from every command and exclude the ones that make no sense** outside a server (not the other way round).
9. Ticket threads: deferred.
10. New and changed commands are in scope for the UX pass; the order is the orchestrator's (`plans/roadmap.md`, UX pass).
11. Embeds: **not by default.** Many bots put everything in embeds, which the owner finds annoying. Plain text, v2 containers or embeds is decided per kind of message after the owner compares Discord's real rendering (`ip!styles`, style showcase); until then M-rules that choose embeds are on hold.

Bot manager role and Discord's command permissions: a bot can't set per-command role permissions with its own token (Discord requires a server admin's OAuth token with `applications.commands.permissions.update`); a server admin can add a role to a command in Server Settings → Integrations, which is Discord's own version of the bot manager role. So the role can't be mapped automatically; commands it allows stay `null` (DF1) until the usage numbers decide.

Each rule has an id (**M1**, **T3**, …) so a review can name it. A rule says what to do; the examples show a good and a bad reply. "Today" quotes the bot as it is.

## 1. Message anatomy

### When a message is v1 or v2

- **M1.** A short answer is a **v1 message**: text only, one to three lines, no components. Results, errors, warnings and information are short answers. v1 text shows in notifications, search and reply previews, and it costs nothing on mobile.
- **M2.** A message with **structure** is a **components v2 message** (a layout): a list, a panel, a help page, a game board, a confirmation, anything with buttons or a select and more than one line of text. Build it with `layout()` (`src/bot/framework/layout.ts`).
- **M3.** Every message is a v2 message in a container (a "card"), except a single line (a short success, a warning, an error): the owner prefers cards (2026-12-12). It has **one container** that holds everything, except a game board that is only a grid of buttons (it can be rows at the top level). Two containers only when the message really has two parts that the user reads apart (for example, a ticket panel and its staff controls).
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
- **M17.** Before the first v2 upgrade of a message that has a poll or attachments, fix the B4 follow-ups (`poll: null`, kept attachments: `plans/roadmap.md`, "Found for the UX pass").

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

- **D1.** A destructive action **asks first** (except as D6 allows), after every check that can fail has passed (permissions, arguments): no confirmation that then fails.
- **D2.** The confirmation is a v2 message with the red accent (M6): a bold question that says exactly what will happen, then one sentence on what is kept and "You can't undo this.", then a row: **the action as the danger button** ("Delete 25 messages", not "Yes" or "Confirm") and **Cancel** (secondary).
- **D3.** Only the member who asked can answer: anyone else gets "Only @name can answer this." privately (the custom_id carries the member; on slash the confirmation is private anyway). Permissions are checked again on the press.
- **D4.** It can be answered for **5 minutes**. There is no timer: a press after that updates the message to "This confirmation expired after 5 minutes, so nothing was deleted. To try again, use </purge:…>." The custom_id carries the time.
- **D5.** After an answer, the message **becomes the result** (update in place, no buttons): "Deleted 25 messages in this channel. Kept 1 pinned message." or "Canceled. Nothing was deleted."
- **D6.** A destructive action that a member repeats often (purge) **asks once**: the confirmation has a "Don't ask me again for 30 days" checkbox (a modal or v2 checkbox, whichever Discord supports where the question is), remembered per member per server; with it set, the action runs at once. Where a confirmation would be useful but a bare question isn't, show what will happen (purge: how many messages, from how many members, the oldest one's time) rather than only "Are you sure?". Owner decision 3.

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

Discord features that make a command easier to find, fill in and trust. For each one, the section gives:

- **What** it is.
- **Today**: where the code uses it.
- **Rule**: what a phase 2 worker does. Each rule has an id (**DF1**, **DF2**, …; DF for Discord feature).
- **Owner-visible**: whether it changes registration or permissions.

Product changes (new commands, user install, threads, application emojis) are not rules here. The owner decided them ("Owner decisions" at the top). The framework's support for each feature is in `plans/framework.md` 2.16; work still to do is under F0 in `plans/roadmap.md`.

### DF1. Default member permissions

- **What:** the permissions a member needs to see a slash command in the picker. Server admins can change it per command in Server Settings → Integrations. The bot still checks its own `requires` on every use.
- **Done (UX pass, Everywhere):** `slash.ts` derives it as below; the message context menu (`menu.ts`) stays `null`, since its actions need different permissions.
- **Rule:** the framework derives it from `requires.runner`:
    - `manage_messages_here` → Manage Messages
    - `manage_channels` → Manage Channels
    - `manage_emoji` → Manage Expressions
    - `ban_members` → Ban Members
    - Several permissions → all of them.
    - A command that `manage_bot` also allows stays `null`. The bot manager role (a stored role that gives access without Manage Server) can't be expressed in Discord's permissions, so hiding these commands would hide them from the role's members.
    - A worker never sets the value by hand.
- **Owner-visible:** yes, it changes registration and what members see (owner question 6).

### DF2. Contexts and integration types

- **What:** where Discord offers a command: in servers, in the bot's DM, in other DMs; installed on a server or by a user.
- **Done (UX pass, Everywhere):** `slash.ts` sets `contexts: [Guild]` on a top-level command whose every command requires a server; others keep Discord's defaults and answer "This only works in a server." where they need one.
- **Rule:** a command with `requires.guild` (nearly all of them) gets `contexts: ["guild"]`, set once by the framework for all such commands. Where a user-install rule check exists (`plans/framework.md` 2.16), a worker doesn't work around it.
- **Owner-visible:** yes, registration changes (owner question 7). User install for games, fun commands and the calculator is owner question 8.

### DF3. Autocomplete

- **What:** suggestions while an option is typed. The handler still checks the value, because the user can type anything.
- **Today:**
    - `autodelete remove` suggests the server's rules ("1 - #auto after 1 second").
    - Duration options suggest completions (`slowmode`, `ticket autoclose`, `autodelete add`).
- **Rule:** every option that names something the server already has in the bot suggests the existing ones, as "name · what it is", at most 25, and none to a member the command would refuse (the framework already does that). Candidates:
    - custom command names (`command remove`, list commands)
    - quickrank names
    - autodelete rule numbers (done)
    - ticket categories (prefer a channel option, DF4)
    - panel names (`/panel edit`, `/panel send`)
    - quote lists
    - reminders, once they can be listed
    - the server's emoji: an emoji option suggests them
- **Owner-visible:** no (registration gains `autocomplete: true`, which is invisible).

### DF4. Typed options

- **What:** options of type user, role, channel (with `channel_types`) and mentionable, `choices` for fixed sets, and `min_value`/`max_value` and `min_length`/`max_length`. Discord checks the value before the bot sees it.
- **Today:**
    - `arg.user`/`role`/`channel` are used in about 15 commands (autodelete, quickrank, emoji, settings, tickets, welcome, pinbottom, panels, info).
    - `channel_types` is supported (`src/bot/framework/args.ts`).
    - `arg.oneOf` gives choices (settings, tickets, quickrank).
    - `arg.number` has no minimum or maximum: purge (1–100), speedrun's place and the debug limit check by hand.
- **Rule:**
    - An option that is a member, role or channel is that type, never a name typed as text. A channel option sets `channel_types` to the kinds the command can use (text, announcement, category).
    - A fixed set of values is `choices`.
    - A number or text with limits declares them, and the bot's own check stays as a fallback for the text form (E4).
- **Owner-visible:** registration changes (option types and limits); members see better pickers. No question needed.

### DF5. Auto-populated selects

- **What:** user, role, channel and mentionable selects, with `default_values` showing what is chosen now.
- **Today:**
    - The panel editor has a role select inside a modal (`panels/editor.ts`).
    - String selects are in `quickrank/ticket.ts` and `games/debug.ts`.
    - `default_values` is used only by the test feature.
- **Rule:**
    - Any message UI that picks roles, channels or members uses the matching select, never "type the name".
    - A select that edits a setting shows the current value with `default_values`, and the message updates in place when a choice is made (I7).
    - Candidates: the panel editor (roles of a role button), role-button setup, the welcome and goodbye channels, the ticket category and log channel, quickrank roles.
- **Owner-visible:** no.

### DF6. Modals

- **What:** labels (with a description), text displays, string and entity selects, radio groups, checkbox groups, checkboxes and file uploads in modals. Discord supports all of these now. `discord-api-types` 0.38.62 has their types (component types 18 to 23), and the framework builds them (`modal({ items })`, `ctx.input`; B4). `@discordjs/core` only passes the payload through, so it needs no support of its own.
- **Today:** the panel editor uses labels and a role select (`labelled()`, `selectInput()`). The welcome, ticket and msgs editors use text inputs. Everything else is only in the test feature.
- **Rule:**
    - An edit of several fields of one thing is one modal, not several commands or several messages: a ticket's welcome text and options, a panel's text and buttons, a welcome message and its channel.
    - A field with a fixed set of values is a select or a radio group, not text.
    - Yes/no is a checkbox.
    - A file the bot imports (quotes, panels) is a file upload.
    - New modals use labels (I8).
- **Owner-visible:** no.

### DF7. Context-menu commands

- **What:** right-click (or long-press) → Apps on a message or a member. Discord allows 5 message commands and 5 user commands per application.
- **Today:** one message command, "interpunct", which opens a menu of actions (msgtools' Edit and View source). There are no user commands.
- **Rule:**
    - A new action on a message is an action in the "interpunct" menu (`messageAction()`), not a new message command. Candidates: "Spoiler" (repost with spoilers), "Create ticket from this message", "Add to a quote list".
    - New top-level commands, message or user, are owner question 10. My recommendation there: one user command, "inter·punct", with info and quickrank.
- **Owner-visible:** a new action in the menu, no; a new top-level command, yes.

### DF8. Timestamps

- **What:** `<t:unix:R>` ("in 5 minutes") and `<t:unix:F>` (date and time), which each reader sees in their own time zone and which count down.
- **Today:** `fun/info.ts`, `fun/remindme.ts` and `fun/simple.ts`. Ticket autoclose and delete notices, the panel editor ("N ms ago"), autodelete and speedrun write lengths or dates as text.
- **Rule:**
    - Every moment (when a reminder fires, when a ticket closes or is deleted, when something was last edited, a speedrun's date) is a timestamp: `R` when it is soon or recent, `F` (or `D` for a day) otherwise.
    - A length that is a setting stays as words ("after 1 hour", T9).
    - In docs markup, a `{Timestamp|…}` command (F0) lets help text use them too.
- **Owner-visible:** no.

### DF9. Silent messages and suppressed embeds

- **What:** `SUPPRESS_NOTIFICATIONS` sends without a notification (pings still show); `SUPPRESS_EMBEDS` sends without link previews.
- **Today:** `silent` exists on `Msg` and layouts but no feature uses it. Suppress-embeds isn't in the framework yet, so links are wrapped in `<…>` by hand.
- **Rule:**
    - A message that the bot sends on its own and that nobody needs to read now is `silent`: pinbottom reposts, autodelete and autopublish notices, ticket log entries, game board posts after a move.
    - Replies to a member's command are not silent.
    - A reply with several links that aren't the point (help, lists) suppresses embeds.
- **Owner-visible:** no.

### DF10. Application emojis

- **What:** emojis uploaded to the application in the Developer Portal. They work in every server and in every interaction reply, whatever @everyone's Use External Emojis permission is. Like command ids, they are per application, so the development and production bots have different ids.
- **Today:**
    - The markers (`MARKERS` in `src/bot/framework/errors.ts`, `{Emoji|…}` in `src/docs/dg.ts`) and the paper soccer pieces (`config/emojis/papersoccer.json`) are emojis on helper servers.
    - Interaction replies use them without a fallback.
- **Rule:** none yet; this is a product change (owner question 5). If approved, the framework reads the application's emojis at startup, as it reads command ids, and looks them up by name, with today's unicode fallbacks. Phase 0 doesn't migrate them.
- **Owner-visible:** yes, the owner uploads the emojis to both applications.

### DF11. Components v2 media

- **What:** a thumbnail beside a section's text, a media gallery (1–10 images), and a file component (an uploaded file shown in the message).
- **Today:** embeds only (speedrun, quote lists, ticket logs). `emoji info` prints the image URL as text. Thumbnails and galleries exist only in `layout.ts`.
- **Rule:**
    - An image that belongs to the answer is a thumbnail or a gallery item with alt text (M8), never a bare URL.
    - Candidates: `emoji info` (the emoji as a thumbnail), speedrun (game cover, run videos as links), help and onboarding (one screenshot where words are not enough), ticket transcripts (a file component).
- **Owner-visible:** no.

### DF12. Threads

No rule: private threads instead of channels for tickets is a product change (owner question 9). Tickets stay channels until then.

### DF13. Localization

- **What:** `name_localizations` and `description_localizations` on commands, and the interaction's `locale`.
- **Decision:** out of scope for phase 2. There are no translations and nobody to keep them current, and every reply would need a translation layer, which the framework deliberately doesn't have (`plans/framework.md` 2.15).
- **Rule:** reply text is written so a later translation is possible: whole sentences in one string, no words built from pieces.
- **Owner-visible:** no.

### DF14. Smaller items

- **Typing indicator:** a text command whose answer can take more than a second calls `defer`, which shows typing (W2). Today: speedrun, quote lists, trivia, randomword.
- **Link buttons to docs:** where the next step is reading a page (help, a complex error, a game's rules), use one link button ("Help: tickets"), last in its row, instead of a bare URL. Today: game rules ("More Help") and debug. Help's "Full Help: <url>" line is a candidate.
- **Ephemeral "Dismiss":** Discord gives every private message its own "Dismiss message" link, so don't add a Close or Dismiss button to a private reply. A finished private confirmation becomes its result (D5); nothing deletes it.
- **Buttons instead of reactions:**
    - New controls are buttons, never reactions to press (`plans/framework.md` 2.15).
    - Today reactions remain in tickets (🗑️, 📝, the invitation ✅), quickrank (rank emojis and ✅), trivia and randomword (✅/❌ on answers), and the ❌ on a failed text command.
    - Phase 2 replaces the ticket and quickrank reactions with buttons on new messages. Messages already posted keep their reactions.
    - The ❌ on a failed text command stays: it is a marker, not a control.
- **Polls:** a question for members to vote on uses Discord's poll (`poll` on `Msg`), never reactions (the vote commands were removed for this reason).
- **Interaction callback `with_response`:** when an element must know its message id, the framework can read it from the callback response instead of making a second request. This is framework work for F0 if a feature needs it.

## 12. Usability first (owner, 2026-12-11)

The UX pass is about **making tasks easier**, not reskinning replies. Sections 1–11 say how a reply looks and reads; this section says what each phase 2 task must do before any of that: look at what members and admins actually try to do with the feature and make those tasks quicker, clearer and harder to get wrong. A phase 2 task that only applies sections 1–11 is not finished.

- **U1. Start from the jobs.** For each feature, list the tasks people use it for (from the docs, the usage numbers and the commands' history), the common ones first: "set up autodelete for a busy channel", "add rules for several bots", "find the rule that deletes my messages", "turn one rule off for a while". For each, count the steps today (commands typed, arguments to remember, ids to look up, round trips) and say what makes it slow or error-prone.
- **U2. Redesign the common tasks**, not only the replies. Allowed and expected, as product changes the owner approves per feature:
    - **panels and editors** instead of one command per change (a message with buttons, selects and modals where a member sets up or manages the whole feature);
    - **bulk actions** (add several rules at once; pick several items to remove);
    - **filtering, sorting and search** in lists ("rules for this channel", "rules for bots", "rules that apply to me");
    - **useful defaults and presets** (the common setups one press away);
    - **discoverability**: the next step offered as a button or a slash mention; empty states that start the setup; errors that offer the fix;
    - **safety**: preview what a change will do, undo where it's cheap, clear state ("paused because I lost a permission");
    - **merging or splitting commands**, renaming confusing ones (with the old names kept working where people type them), and new commands where a task has none.
- **U3. Check each item is useful.** Every setting, rule type, command and option either serves a task from U1 or is proposed for removal (with usage numbers; removed text commands get a removed notice). A list shows what a member needs to act on each item (what it does, where, since when, whether it's active), not internal ids.
- **U4. Build it, then show it.** Be bold: change, merge, rename, add or remove commands where that makes the tasks better. The owner reviews **implemented features, not plans**: the worker builds the redesign fully on its branch, with a demo flow for each common task (`npm run demo -- --before origin/main`) and the steps before and after in the report. The owner approves or asks for changes in the demo; nothing merges to main before that. Don't ask the owner to approve a proposal first.

Example, autodelete (owner): today, `autodelete list` is a numbered list and every rule is its own `autodelete add …` command. Better: an autodelete panel that lists the rules (filterable by channel, by who they apply to, by type), adds rules quickly (pick channels and roles or users from selects, a duration from presets, several at once), and edits, pauses or removes a rule from its row. The paged list sample in this guide shows the look, not this redesign.

## 13. Checklist for phase 2

Run this against every command, button and message of the feature. Each line names the rules it checks. Line 0 comes first.

0. Usability (section 12): the feature's tasks listed with their steps today; the common ones redesigned (panels, bulk actions, filters, defaults, discoverability); each setting, rule type and command useful or proposed for removal; built boldly, with before/after steps and a demo flow per common task for the owner's review? (U1–U4)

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
17. Discord features: typed options with limits and channel types, autocomplete for existing things, selects with defaults, one modal for a multi-field edit, timestamps for moments, silent bot-initiated posts, buttons not reactions? (DF3–DF9, DF11, DF14)
18. Docs text follows `plans/docs-style.md`, and the docs examples show the new replies (recorded examples where possible).

## Samples

Four commands in this style, behind `INTERPUNCT_UX_SAMPLES=1` (`src/bot/features/uxsamples/`): only the demo and the samples' tests set it, so the bot's behaviour on `main` doesn't change.

| sample                      | shows                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------- |
| `set prefix`                | a setting: E2 denial, T7 information, T4 success, private on slash, a mention (S5)    |
| `purge`                     | a destructive action: E4 usage, D1–D5 confirmation, I5 someone else's press           |
| `autodelete list`           | a list: L1–L4, pagination by page buttons, S2 text forms vs slash mentions            |
| `/play rock_paper_scissors` | a game: M2–M5 board, I1 labels, I4 finished, I5 presses that can't count, A1 in words |

```bash
npm ci
npm run demo -- --ux-samples
```

Then open <http://127.0.0.1:4321/>: the left side is the bot as it is, the right side the samples; use the commands in the playground. (Their scripted flows were removed on 2026-12-12, when flows became before/after user stories; a sample's story can be written again when it is worked on.)
