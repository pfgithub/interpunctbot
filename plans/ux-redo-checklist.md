# UX redo checklist

Every user-facing command, menu action, button and message the bot sends, grouped so each group can be redesigned in one go, with its demo story. Work down the list; tick a line when its group is built and has a story in `demo/flows/`. The order within the list is a suggestion: groups near the top are used most or shape the rest.

How to use it: pick the next unticked group, list what its users want to get done (`plans/ux-style.md` rule 1), redesign, build it in full on `ux-proposals`, add a before/after story, then tick its lines here and say which group did it. The owner reviews the built group in the demo; nothing merges to main before the owner approves it there (`plans/roadmap.md`, UX pass scope).

`[x]` is redone on `ux-proposals`; `[ ]` is not yet. A line in _italics_ is a decision to make, not something to build.

## The rule: one way to do each thing

A redesign replaces the old commands; it doesn't add a second way next to them (owner, 2026-12-13). The goal is one cohesive UX, not a new UX on top of the old one. Be kind to the people who remember the old commands:

- **Text commands:** each old command stays only as a short notice (`moved()` in `src/bot/framework/notices.ts`) that names the new command and what to press there, whatever was typed after it. No "removed", no "complain" line: the command moved, it didn't go away.
- **Slash commands:** the new command keeps the old command's first word (`/ticket`, `/quickrank`, `/command`, `/autodelete`, `/panel`), so typing the old name in Discord's command list finds it. The old subcommands are gone.
- **Nothing is lost:** before an old command goes, the new interface does everything it did (the ticket panel got the closing settings and Turn tickets off for this). Something the redesign didn't cover stays, and is listed here as a decision.
- **Everything points to the new way:** help pages, error messages and other replies that named an old command name the new one.
- **Stories:** the before side runs on `origin/main`, so it keeps the old commands; a world `setup` that needs an old command pairs it with the new way (`demo/README.md`, World).
- **A way people rely on doesn't just go:** removing something that isn't a command, like ranking by reaction, needs a long time where it still works and says what replaces it, as the moved commands do.

## The rule: as quick as before, or quicker

Count the taps and clicks (on a phone too) for the same job before and after (owner, 2026-12-13). The new way may take more only in proportion to how rarely it's done:

- **Things done often** (giving a rank, answering with a saved reply, closing a ticket) stay as quick as before or get quicker. A clearer screen doesn't pay for extra taps here.
- **Setup** can trade a few taps for clarity, since it's done once. It still has to be quick in bulk: setting up 20 ranks or 20 channels should not mean 20 rounds of the same steps.
- **The win to aim for** is the autodelete panel: one rule for 20 channels, where before it took 20 commands.

Where things stand (taps on a phone; a typed command is its typing plus Send):

| Job                                           | Before                                                                                                                  | After                                                                                                                            |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Give a rank by reaction                       | hold, emoji, ✅ (3)                                                                                                     | the same (3)                                                                                                                     |
| Give a rank from the message                  | (no way)                                                                                                                | hold, Apps, interpunct, the rank (4)                                                                                             |
| Give a rank by name                           | `/rank`, member, name, Send                                                                                             | the same                                                                                                                         |
| Add 20 ranks with names and emojis            | 40 typed commands                                                                                                       | one role menu: open, 20 roles, close (22); names and same-named emojis are set                                                   |
| Answer with a saved reply                     | type `ip!name`, Send                                                                                                    | the same; or reply under the question from the message (4)                                                                       |
| Add a saved reply                             | one typed command                                                                                                       | `/command`, Add a reply, the form, Save (setup)                                                                                  |
| One autodelete rule in 20 channels            | 20 typed commands                                                                                                       | `/autodelete`, Add, the 20 channels in one menu, the time, Save (about 25 taps, no typing)                                       |
| Set up tickets (the story)                    | 19 steps, 13 of them typed commands                                                                                     | 17 steps in one panel, no syntax                                                                                                 |
| Welcome and goodbye messages (the story)      | 8 steps, 4 typed commands                                                                                               | 12 steps in the panel (setup, rare)                                                                                              |
| Make the welcome message fancy                | (no way)                                                                                                                | Edit in the panel, the editor link, design, Copy design code, paste, Submit (setup, rare)                                        |
| Fix a typo in the welcome message             | the whole `msgs user_join set` command again, message and all                                                           | Apps → interpunct → Edit on the message, fix, Submit (4; the posted one is fixed too)                                            |
| Change the prefix                             | `ip!set prefix !` (typing)                                                                                              | `/settings`, General's Open, Change, type, Submit (setup, rare)                                                                  |
| See what the bot is set up to do              | (no way: a list command per part, where there is one)                                                                   | `/settings` (1)                                                                                                                  |
| A member picks a role                         | press its button (1)                                                                                                    | the same (1)                                                                                                                     |
| Role buttons for 3 games, with a line of text | 3 × `/button role`, name, role, Send, then Apps → interpunct → Edit for the text (about 17 taps and typing, 3 messages) | `/panel`, the role menu with 3 roles, Write the text, Post (about 10 taps, 1 message)                                            |
| One more role button later                    | `/button role`, name, role, Send (4 and typing, a message of its own)                                                   | Apps → interpunct → Edit buttons, the role, Save (8, in the same message; setup, rare)                                           |
| A picture in the welcome message              | its link in the text (typing)                                                                                           | post it, its Copy Media Link pasted in the editor, Copy design code, paste it in the form (about 6, and the editor; setup, rare) |

## Done so far

### Welcome and goodbye messages (welcome)

- [x] `/msgs setup`, `ip!messages`: the welcome and goodbye panel (on or off, channel, text, Edit form, Preview), replacing `messages set/remove welcome/goodbye`
- [x] The old commands (`messages set welcome`, `settings events welcome`, …) say where they moved
- [ ] The welcome and goodbye messages themselves when a member joins or leaves (their text is the server's; what the bot adds, and the errors when it can't post)

### Fancy designs (a design code from the website)

- [x] A design: a components v2 message (a box, text, sections, pictures, separators, link buttons) as a code, `ipd1.` then deflated JSON in base64url. No server: the editor gives the code, it's pasted in Discord, and the bot links to the editor with the code in the address
- [x] The welcome and goodbye form takes plain text or a design code, and links to the editor on the website with the message in it
- [x] Edit message (Apps → interpunct → Edit) on a welcome or goodbye message opens its setting, for someone who may change it; the message they opened changes too
- [x] Edit message on any fancy message of the bot's opens its design code with the editor link; on a plain one, pasting a code makes it fancy
- [x] The editor: opens a design from its link, Copy design code
- [x] The editor on the website itself, at https://interpunct.info/editor, where the bot's links point: the demo's editor, built into the website by `scripts/build-editor.mjs` (`npm run website:build`)
- [x] Designs for the other messages people set: a ticket's first message, the message with the Open a ticket button, saved replies (typed, and Answer with a saved reply), the message above role buttons (the design's own link buttons join the role buttons) and `/msgs send`
- [x] The bot's parts are blocks in the editor (an inter·punct group): the member's mention (`{Mention}`), Close and Claim, the rank menu, Open a ticket, role buttons, and a posted message's own rows. A design puts them anywhere, a box included; the bot swaps each for the real thing, and puts a part the design has no block for at the end. A block a message can't have is refused with its name. The form's editor link opens with that message's blocks in it
- [x] Edit message keeps the bot's rows as blocks where they are (role buttons, Close and the rank menu, Open a ticket), so a design can move them
- [x] Save as a saved reply on a fancy message keeps its design
- Left plain on purpose: ticket notices (claimed, your ticket is here), short lines about what just happened; the question before a ticket opens, a form's title of 45 characters; rank names and autodelete prefixes, which are lists, not messages; saved panels of the old editor, which have no design (a design lives on the posted message)
- [ ] Later, with a backend: a short link instead of a pasted code, and saved designs by name
- [x] Pictures are posted in Discord first: the picture's Copy Media Link (on a phone: hold it, Share, Copy Link) goes in the editor (owner, 2026-12-13: no command of the bot's for it)
- [x] A design's pictures must be on Discord (cdn.discordapp.com, media.discordapp.net); the bot keeps their links without `ex`/`is`/`hm`, sends them without checking, and keeps no copy. A deleted message takes its picture with it (owner, 2026-12-13: someone notices when new members get no picture)
- [x] Form uploads aren't used: their links are `/ephemeral-attachments/` and stop working without the signature (owner's picture tests, 2026-12-13)
- [x] Every message the bot sends or edits with pictures in a layout is checked for Discord's content scanning (a picture by link: `content_scan_metadata`; an uploaded file: its attachment flags) in Discord's answer and in Message Updates for 15 minutes after; a marked one is deleted. The watch is in memory, so a restart forgets it. `pictest link` shows the scan result
- [ ] Pictures in the editor's preview: a link without its signature doesn't load in a browser, so the preview shows a box saying the picture shows in Discord. A fresh Copy Media Link is signed, so it shows for a day
- [ ] Ticket transcripts copy every file when it's sent and never read its flags. Discord may set the scanning flags later (a Message Update), so checking them at the copy may see none; `pictest watch` shows how long Discord takes, and then transcripts can mark a flagged copy as a spoiler or leave it out

### Autodelete (autodelete)

- [x] `/autodelete`, `ip!autodelete`: the panel of rules (cards, a channel filter, Add a rule / Edit as a page of parts, off switch)
- [x] `autodelete add`, `autodelete remove`: say where they moved; `autodelete restrict`, `autodelete bypass`: never finished, say what to use
- [x] `autodelete list` (hidden): opens the panel
- [ ] The paused notes when the bot can't delete in a channel (`pause.ts`)
- [ ] `autopublish add`: publishing announcement channels' messages, and its errors

### Quickrank (quickrank)

- [x] `/quickrank`: the panel of ranks (cards, Add a rank / Edit page, who may give ranks)
- [x] Apps → interpunct on the member's message: a button per rank, one tap gives it; Give a rank there (more ranks than fit, or a time to type) opens a panel with every rank and "Type their time"; the announcement as a reply, the private Undo
- [x] Add many ranks at once: a role menu on the panel; each role becomes a rank named after it, with the server emoji of the same name
- [x] The rank menu on a ticket's first message (changed with the tickets group)
- [ ] `rank` (`ip!rank @member name`): giving a rank by command
- [ ] Ranking by reaction (a moderator reacts with a rank's emoji) and its answers
- [x] `quickrank list`, `quickrank add named/time/reaction/provides`, `quickrank remove role`, `quickrank set role`: say where they moved
- [x] The quickrank help and error pages point to the panel
- Ranking by reaction stays: it's the quickest way (owner, 2026-12-13). `/rank` stays too. Their answers still use the old wording ("You were given the roles…"), unlike the reply under the message.

### Tickets setup (tickets)

- [x] `/ticket`: the settings panel (status, category with Fix it, staff ping, transcripts, autoclose, welcome message, question form, Post the button, Open a test ticket)
- [x] The question members answer in a form before their ticket opens
- [x] The panel's closing settings (delete time, members closing their own ticket, the DM on close) and Turn tickets off, so the old commands could go
- [x] `ticket category`, `ticket invitation`, `ticket welcome`, `ticket transcripts`, `ticket ping`, `ticket autoclose`, `ticket deletetime`, `ticket creatorcanclose`, `ticket dmonclose`, `ticket disable`, `ticket diagnose`, `ticket logs`, `ticket info`, `createticketbtn`: say where they moved
- [x] The ticket help pages, and the replies that named `ticket category` or `ticket welcome`, point to the panel
- [ ] Invitations by reaction (set up before the panel) still open tickets; the panel only posts buttons

### Saved replies (customCommands)

- [x] `/command`: the panel of saved replies (Edit form, several lines)
- [x] Apps → interpunct → Save as a saved reply
- [x] Apps → interpunct → Answer with a saved reply
- [x] `command add`: says where it moved; `command remove` on a saved reply says so too
- [x] The custom commands help page points to the panel
- [ ] Running a saved reply (`ip!name`): what the member sees
- [ ] Quote lists: `lists add`, `lists edit`, `lists list`, `command remove` (for lists and panels' commands), and running a list (pastebin quotes, `single`, `quickread`)

### Games (games)

- [x] `/play`: one command for every game, with a menu (game, opponent, Start) when no game is named; the text commands (`ip!tictactoe` and the rest) stay
- [x] One lobby for every two-player game: Join, Cancel and Rules; a challenge pings the member picked and only they can join; picking yourself plays alone
- [x] Rematch when a game ends, which challenges the other player again
- [x] `rock_paper_scissors` in the new style (the sample it was drawn from is gone)
- [ ] Turns and the boards themselves: the boards are in a box now, but their buttons and text are as before
- [ ] `trivia`, `randomword`, `goi`, `calculator` once started

## To do

### Everywhere (framework): do first, since every group builds on it

- [x] Error replies: permission errors (`requires`) name the permission in bold, where, and what for ("to use /purge"); usage errors say what went wrong, the usage, an example on text, and one Help link; internal errors are one text everywhere with a code and the support link, shown even where the server hides errors; hidden errors are counted (`error_hidden`); the `× Error:` style is gone. Story: `story-everywhere`
- [x] The unknown-command reply ("I don't know the command `ip!purj`…") and mentioning the bot alone (it says the prefix and where to start; before, it said nothing)
- [x] Buttons pressed by someone else (`onlyFor`: "Only @name can … To … yourself, use …"), expired buttons (they say nobody used them for 90 days and name the command for new ones, `openedBy`), out-of-date ones and forms, buttons and commands the bot no longer has. The games' own "not your turn" texts are for the games group
- [x] Confirmations (`confirmation`, `askedBy`, `checkAnswer`, `finished` in `src/bot/framework/asking.ts`: red, the action as the button, only the asker, 5 minutes, becomes the result) and paged lists (`pageOf`, `pageButtons`). Turn tickets off uses them; each group moves its own confirmations and lists over
- [x] Slash commands: members don't see commands they lack the permission for (`default_member_permissions` from `requires.runner`; the bot manager role is gone, so settings commands are hidden from members without Manage Server, and someone who had the role is told why it stopped working), server-only commands aren't offered in DMs, the sync now sends these changes; the cut-off descriptions and the "Configure …" group descriptions are rewritten
- [x] The double space after `@user,`; "Succesfully", "Skipped 1 pinned messages", "permisison", "occured"; any Discord error answered as missing permissions; the user-visible "TODO" errors; the unreachable "error in argument"

### Tickets in use (tickets)

- [ ] The ticket button message members press
- [x] What a press of Open a ticket answers: "Your ticket is open", or "You have a ticket open already"
- [ ] A new ticket channel: its first message, the staff ping, the controls; Claim only posts the claim notice (the first message isn't changed to show who claimed it)
- [x] Closing a ticket with Close: it closes at once, with no question, as the 🗑️ reaction on old tickets does; Reopen on the notice is the undo (owner decision, 2026-12-14: a question and Reopen together make no sense)
- [x] The notice when it closes: who closed it or why, Discord's countdown to the delete, and Reopen, which brings the ticket back until the channel is deleted (the delete then deletes nothing)
- [x] Autoclose: the creator is told when a quarter of the time is left (at most an hour before) that a message keeps it open; the close says why in one notice
- [ ] Transcripts and the logs channel's messages
- [x] The DM sent on close names the server and where to open another ticket

### Settings and help (settings, help)

- [x] `/settings`, `ip!settings`: one private panel with every part (welcome and goodbye, tickets, ranks, autodelete, saved replies, role buttons, General), each with where it stands and Open. Open turns the same message into that part's panel; its ‹ All settings turns it back
- [x] General: the prefix, who can change settings (Manage Server; the bot manager role is gone, and `set managebotrole` says so), who sees errors and unknown commands, fun on or off, replacing `set prefix`, `set showerrors`, `set showunknowncommand`, `set managebotrole`, `fun`; the old commands (and `settings prefix` and the like) say where they went
- [x] Each part's own command stays as a shortcut to its page (`/ticket`, `/quickrank`, `/autodelete`, `/command`, `/msgs setup`, `/panel`), not `/settings quickrank`: the name people remember opens it in one step, and Discord can't run `/settings` alone if it has subcommands
- [x] No dead ends (owner, 2026-12-13): every page reached from `/settings` has ‹ All settings, and its own inner pages lead back to it (Cancel, Back, Done). A part that can't offer a way back doesn't belong in settings. The home's buttons say →
- [ ] _`/msgs setup` could become `/welcome`, to match the others_
- [x] `help`, `about`: one panel, the page's short part with an Open button for the settings it's about and a link to the rest on the website (2026-12-15). Help entries live next to their feature's code; /help suggests pages as you type from the same index the website gets; the website shows the same panel, drawn as Discord draws it, above the rest
- [x] `/help` is one private message to move around in (2026-12-15): five categories (`help/catalog.ts`, which the website's help page is built from too), each listing its topics with their command, what they're for and where they stand on the server, with Details and Open; a topic's page; ‹ Back, a menu that jumps to any topic, and Share, which posts the page for everyone. Members only see what they can use
- [ ] _Pictures of each panel beside its topic: needs a browser to turn the demo's drawings into images (not installed)_
- [x] The docs examples the help pages show are flows the tests play (`demo/flows/examples/`), and a drift test keeps help in step with the commands (`src/bot/site/drift.ts`)
- [ ] _The website's search could use the help index (`public/help-index.json`) too; it keeps Pagefind's full-text search for now_
- [ ] `invite`, and what a server sees when the bot joins (onboarding)

### Moderation tools (channels, msgtools, pinbottom, autoban, emoji)

- [ ] `purge`, with the ask-once confirmation and progress
- [ ] `slowmode set`
- [ ] `send`, `spoiler`
- [ ] `sendmsg`, `editmsg`, `updatemsg`, `viewmsgsource`, and Apps → interpunct → Edit, View source
- [x] `pinbottom`: a /settings page (also `/msgs pinbottom`, `ip!pinbottom`) listing each channel's message with Edit and Stop, and Keep a message at the bottom (a form: channel, then text or a design code). Saving posts it at once; Stop deletes the last copy. Typing the old `ip!pinbottom #channel message` opens the page and says what you typed wasn't saved
- [x] `autoban add`, `autoban list`, `autoban clear`: a /settings page (also `/autoban`) with the words, a menu to remove some, Add words (a form, one per line) and a warning when the bot can't ban; the old commands say where they went
- [ ] What happens when a member is banned on join (nothing says so)
- [ ] `emoji restrict`, `emoji unrestrict`, `emoji inspect`

### Role buttons (panels)

- [x] `/panel`: a private builder showing the message as it will look; one role menu adds a button per role (named after it, with the same-named server emoji); Write the text, Add a link; a button's page (text, emoji, color, role or link, order, Remove); Post in a channel
- [x] Changing a posted message: Apps → interpunct → Edit buttons opens the same builder, Save changes it in place, Post a copy posts it elsewhere
- [x] What a role button answers when pressed ("You have @role now. Press the button again to take it off.")
- [x] `newpanel`, `editpanel`, `sendpanel`, `grantrolebtn`, `givetext`, `giverole`, `giveemoji`: say where they moved; the buttons help page is rewritten
- [ ] Saved panels: the builder opens them from a menu, but can't save new ones or make a server command that posts one (the panel commands made before still work). _Keep it that way, since a posted message can be copied, or add saving back?_
- [ ] Editor messages posted before still work: retire them with a notice, as the moved commands do
- [ ] `/button role` is gone and typing "button" doesn't find `/panel`: is that fine for a command people rarely type?
- [ ] The "names with spaces" (`/arg/backtick`) help page has no command left that uses it

### Speedrun (speedrun)

- [ ] `wr`, `pb`, `leaderboard`, `speedrun rules`
- [ ] `speedrun set`, `speedrun disable`

### Fun and info (fun)

- [ ] `remindme`, and the reminder it sends later
- [ ] `members`, `userinfo`, `stats`
- [ ] `minesweeper`
- [ ] Small fun commands: `ping`, `pong`, `needle`, `bubblewrap`, `award`, `botdev`, `notdev`, `load`, `time`, `color`, `play`, `accept all`, `tiny`, `small`, `vdb`, `inspirobot`, `cube`, `snek`

### Old command notices (channels, panels, welcome, autodelete)

- [ ] The replies to renamed or removed commands (`spacechannels`, `listroles`, `vote`, `spyfall`, `settings …`, and the rest in `channels/removed.ts`): one wording for all of them

### Logging (logging)

- [ ] `log download`, `log reset`, `log disable`, `log enable` (hidden)

### Bot owner and debugging (debug)

- [ ] `test`, `diagnose`; the owner-only commands (`success`, `error`, `warn`, `crash`, `restart`, `setautodeletelimit`) only need to work

### Tests and docs (when preparing to merge)

- [ ] The scenario tests of the commands that moved (tickets, quickrank, custom commands, pinbottom, autoban) test the notices and the panels instead
- [ ] The ticket scenario tests expect the new close and autoclose notices (with the autoclose warning); a test of Reopen and of the warning
- [ ] The game tests (games-slash, games-buttons, games-wire, games-battleship and the rest, and the registration-order snapshot) expect `/play` without subcommands, boards in a box and the new lobby text
- [ ] The website's help pages and examples match the new replies (the DOC pass in `plans/roadmap.md`)
