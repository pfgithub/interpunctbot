# UX redo checklist

Every user-facing command, menu action, button and message the bot sends, grouped so each group can be redesigned in one go (one group per UX proposal, with its demo story). Work down the list; tick a line when its proposal is built and has a story in `demo/flows/`. The order within the list is a suggestion: groups near the top are used most or shape the rest.

How to use it: pick the next unticked group, list what its users want to get done (`plans/ux-style.md` section 12), redesign, build it on `ux-proposals`, add a before/after story, then tick its lines here and say which proposal did it.

`[x]` is redone in a UX proposal on `ux-proposals`; `[ ]` is not yet. A line in _italics_ is a decision to make, not something to build.

## Done so far

### Welcome and goodbye messages (welcome)

- [x] `/msgs setup`, `ip!messages`: the welcome and goodbye panel (on or off, channel, text, Edit form, Preview), replacing `messages set/remove welcome/goodbye`
- [x] The old commands' notices (`messages set welcome`, `settings events welcome`, …) say what replaced them
- [ ] The welcome and goodbye messages themselves when a member joins or leaves (their text is the server's; what the bot adds, and the errors when it can't post)

### Autodelete (autodelete)

- [x] `/autodelete`, `ip!autodelete`: the panel of rules (cards, a channel filter, Add a rule / Edit as a page of parts, off switch)
- [x] `autodelete add`, `autodelete remove`, `autodelete restrict`, `autodelete bypass`: notices pointing at the panel
- [x] `autodelete list` (hidden): opens the panel
- [ ] The paused notes when the bot can't delete in a channel (`pause.ts`)
- [ ] `autopublish add`: publishing announcement channels' messages, and its errors

### Quickrank (quickrank)

- [x] `/quickrank`: the panel of ranks (cards, Add a rank / Edit page, who may give ranks)
- [x] Apps → interpunct → Give a rank: the form, the announcement as a reply, the private Undo
- [x] The rank menu on a ticket's first message (changed with the tickets proposal)
- [ ] `rank` (`ip!rank @member name`): giving a rank by command
- [ ] Ranking by reaction (a moderator reacts with a rank's emoji) and its answers
- [ ] `quickrank list`, `quickrank add named/time/reaction/provides`, `quickrank remove role`, `quickrank set role`: still answer the old way
- _Keep the old setup commands as text commands behind the panel, or remove them?_

### Tickets setup (tickets)

- [x] `/ticket`: the settings panel (status, category with Fix it, staff ping, transcripts, autoclose, welcome message, question form, Post the button, Open a test ticket)
- [x] The question members answer in a form before their ticket opens
- [ ] `ticket category`, `ticket invitation`, `ticket welcome`, `ticket transcripts`, `ticket ping`, `ticket autoclose`, `ticket deletetime`, `ticket creatorcanclose`, `ticket dmonclose`, `ticket disable`, `ticket diagnose`, `ticket logs`, `ticket info`: kept as text commands, answers unchanged
- [ ] `createticketbtn`: the old way to make a ticket button
- _Keep the subcommands as text behind the panel, or remove them?_

### Saved replies (customCommands)

- [x] `/command`: the panel of saved replies (Edit form, several lines)
- [x] Apps → interpunct → Save as a saved reply
- [x] Apps → interpunct → Answer with a saved reply
- [ ] `command add`, `command remove`: still answer the old way
- [ ] Running a saved reply (`ip!name`): what the member sees
- [ ] Quote lists: `lists add`, `lists edit`, `lists list`, and running a list (pastebin quotes, `single`, `quickread`)

## To do

### Everywhere (framework): do first, since every group builds on it

- [ ] Error replies: permission errors (`requires`), usage errors, internal errors with a code, the hidden-errors setting
- [ ] The unknown-command reply and mentioning the bot
- [ ] Buttons pressed by someone else, expired or inactive buttons and forms
- [ ] Confirmations (destructive actions) and paged lists
- [ ] Slash commands' names, descriptions and option hints in Discord's command list; who sees which command (`default_member_permissions`, server only)
- [ ] The double space after `@user,` and the other text quirks in `plans/roadmap.md`, "Found for the UX pass"

### Tickets in use (tickets)

- [ ] The ticket button message members press, and what a press answers
- [ ] A new ticket channel: its first message, the staff ping, the controls
- [ ] Closing a ticket: the close button or command, the confirmation, who may close
- [ ] Autoclose warnings and closing, the delete timer (`ticket_autoclose`, `ticket_delete`)
- [ ] Transcripts and the logs channel's messages
- [ ] The DM sent on close

### Settings and help (settings, help)

- [ ] `set prefix`, `set showerrors`, `set showunknowncommand`, `set managebotrole`, `fun` (turning fun commands on or off)
- [ ] `help`: the help pages in Discord, `about`, `invite`
- [ ] What a server sees when the bot joins (onboarding), and the docs examples the help pages show

### Moderation tools (channels, msgtools, pinbottom, autoban, emoji)

- [ ] `purge`, with the ask-once confirmation and progress
- [ ] `slowmode set`
- [ ] `send`, `spoiler`
- [ ] `sendmsg`, `editmsg`, `updatemsg`, `viewmsgsource`, and Apps → interpunct → Edit, View source
- [ ] `pinbottom`, and the reposted message
- [ ] `autoban add`, `autoban list`, `autoban clear`, and what happens when a member is banned on join
- [ ] `emoji restrict`, `emoji unrestrict`, `emoji inspect`

### Panels and role buttons (panels)

- [ ] `newpanel`, `editpanel`, `sendpanel`: the panel editor (including its "TODO" errors)
- [ ] `grantrolebtn`, and what a role button answers when pressed
- [ ] `givetext`, `giverole`, `giveemoji`: notices

### Games (games)

- [ ] Board games: `tictactoe`, `ultimatetictactoe`, `infinitetictactoe`, `connect4`, `checkers`, `circlegame`, `papersoccer`, `goi`, `battleship` (joining, turns, giving up, the end)
- [ ] Quick games: `rock_paper_scissors`, `trivia`, `randomword`, `calculator`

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

### Docs (last)

- [ ] The website's help pages and examples match the new replies (the DOC pass in `plans/roadmap.md`)
