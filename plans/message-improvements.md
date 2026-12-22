# Message improvements (proposal)

A review of every message, form and answer the bot sends, as recorded from the scenario tests (`npm run strings:record`: about 1,200 distinct messages), against what Discord offers: components v2 (containers, sections, thumbnails, galleries, files, separators, the new collapsible and overflow menu), modal inputs (radio, checkbox, color picker), selects with defaults, live timestamps, `silent`, replies, app emojis and context-menu commands. It respects `plans/ux-style.md` and the owner decisions in `plans/ux-redo-checklist.md`; nothing here reopens a decision made there.

Effort: S (an hour or two), M (a day), L (more).

## 1. Bugs to fix first

- [ ] **`/quickrank` stops opening at 9 ranks.** Each rank is 3 components in one container, and the list doesn't page. 9 ranks (8 from `ip!quickrank`) passes 40 components, so `wireLayout` throws. Add many ranks takes up to 25 roles, so one press gets there. After that, every `/quickrank` is an internal error, and the ranks can't be removed. Reproduced: 12 roles through Add many, then `/quickrank` again. Fix: page at 5 with `pageOf`/`pageButtons`, one card per rank (as autodelete does), and a test with 30 ranks. M
- [ ] **The `/ticket` panel is at exactly 40** in the test "a category where @everyone can't send messages". One more line (Stop the logs, a ⚠️, `unposted`) and it throws the same way, for exactly the servers that need the panel. Guard with `fitsLimits`, and see 2.4 for room. S, then M
- [ ] **Saved replies past 15 and pins past 8 can't be reached** from their panels. Only their names are listed, and pinbottom with 8 pins is at about 39 components. Fix with the list pattern (2.2). M
- [ ] **Bot text outside the catalog.** `custom-commands/quote-lists.ts:165-169` builds the quote card's frame (italics, `— author`, `-# 2/3 · ip!maths`) as a raw string through `userMarkdown`. It belongs in the catalog (CLAUDE.md). S
- [ ] Dead ends and wrong text:
    - `ip!tiny` and `ip!small` with no text answer just "@member, ".
    - `fun.jokes.cube.answer` names `ip!tutorial cube`, which doesn't exist.
    - `panels.view.opens` shows "Opens ." for an empty link.
    - `quickrank.give.greyedOut` says "Greyed out" on the select form, where nothing is greyed out.
    - `quickrank.docs.deletedRole` says to delete the rank and add it again, but Edit can change the role.
    - Battleship's private boards keep the 20 aim buttons enabled after the game ends, and on views where they do nothing. Their board says "then Place Ship" with no such button there. "Both players are ready." stays under the result.
    - `help.argPages.argEnumNotFound` says "Pick one of the options listed above", with nothing above.

    S each

## 2. Changes across the bot (most leverage)

### 2.1 Answer text commands with a reply, not `@member, `

**Now:** in 13 areas, a layout answer to a text command starts with a lone text display `"<@you>, "` above the card. It costs one of the 40 components, and a plain answer starts "<@member>, Thanks…" with a capital after the comma.

**Proposal:** send them as a Discord reply to the command (`message_reference`, `replied_user: false`, already in `framework/text.ts` as `asIs`) and drop the prefix. Keep the prefix only where the command message is deleted (purge, spoiler).

**Why:** the answer is visibly tied to its command, nothing pings (rule 16), and it frees a component. M, in the framework.

### 2.2 One list pattern for every list

Autodelete gets lists right: one container per item with a state accent, Edit as the section's accessory, the problem written inside the card, pages of 5, and a filter or jump select. Quickrank, saved replies and pinbottom put every item in one container and cut it off (1). Autopublish gives each channel a card whose Edit opens the same page, and the header counts them as rules.

**Proposal:** a framework helper (`cardList`) that every panel list uses:

- The heading and counts.
- Item cards (green ok, orange needs fixing, grey off: rule 5).
- Pages of 5.
- A jump select past one page ("Jump to a reply").
- The same empty state ("No ranks yet." / "None yet." / "Off" are mixed today).

Autopublish becomes one card listing its channels. M, then S per area

### 2.3 Overflow menus for rare and dangerous actions, never for the common one

The ⋯ menu adds a tap, so it is only for actions that are rare or destructive, where the extra tap protects. Edit, Close, Claim, Give rank, the game moves and snooze stay buttons.

| Where                                                                               | Into ⋯                                                                       |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Autodelete rule page: red "Delete this rule" beside "‹ Cancel"                      | Turn this rule off, Delete this rule (danger)                                |
| `/ticket` panel action row (up to 5 buttons, the danger one beside the test button) | Stop the reactions, Stop the logs, Turn tickets off (danger, still asks)     |
| Game boards: Give Up among the moves (a whole row in infinite tic tac toe)          | Give up (danger), Rules if 2.5 isn't done                                    |
| Autoban ban notice                                                                  | Remove "word" from autoban, Autoban settings                                 |
| Help category pages: a row of 5 long Open buttons away from their topics            | per topic: Details, Open …, On the website (trade-off: Details takes 2 taps) |

S each. An overflow menu counts 1 plus its items toward the 40, so fix the budgets first.

### 2.4 Collapsibles for what is read once, then skipped

Opening a part is local and sends nothing, so it suits reference text that would otherwise make a panel a wall on a phone.

- **Help pages** (2,700–2,900 characters of `###` parts): the first paragraph, "On this server" and Open stay. "What members see", "Common problems" and "Examples" become closed parts. The website stays whole (rule 15). M
- **Game rules:** a "Rules" part at the bottom of every lobby and board, from the game's help entry. This replaces the Rules button, its private answer and its five different formats. Tic tac toe, the circle game and rock paper scissors get rules at all. Mind checkers' 25 components. M
- **`/ticket` closing settings**, as one part whose description gives the values ("Never · delete after 1 minute · only staff close"). This shortens a 3-screen panel and frees room (1). M
- **Small print shown on every view:** saved replies' "How members use them", autodelete's long prefix lists ("All 26 texts"), `/diagnose`'s server ID and shard. S each

Not for anything that must be read before pressing: confirmations, errors, the internal-error code, purge's question. Not around select-driven form parts either: each choice re-renders the message, and an unexpanded part would fold again.

### 2.5 State in the accent, written in words too (rule 5)

- **Game boards:** the colour of the player to move, gold or green for a win, grey for a tie, a cancel, or nobody joining. One parameter on `gameMessage`. S
- **A ticket's first card:**
    - green while open;
    - on close: grey, "-# Closed by @x", Close and Claim disabled;
    - Reopen restores it;
    - the member's avatar as a thumbnail.

    M

- **Other cards:**
    - the autoban panel's card: on, off, or orange without Ban Members, with the warning inside;
    - welcome's off cards: grey;
    - purge's progress card.

    S

- Ticket and quickrank headings sit inside the container in one panel and outside in the other. Welcome has no `areaHeader` at all. The role-buttons builder puts its heading inside the preview. Put them all outside, as most pages do. S

### 2.6 Errors and notices that lead somewhere

- **Moved notices** (29 of them): add the area's **Open …** button, the same `areaButton` help uses. One tap instead of finding the command. M
- **Stale presses** (6 near-duplicate texts, 3 of them "use the command again" without naming it): one wording, always name the command, and add a button that opens it fresh. M
- **Usage errors:**
    - join "The user is missing." with "This needs a user";
    - Usage and Example in `-#`;
    - Help as a button that opens the page privately;
    - no Usage line on slash commands, where Discord's form shows it.

    S, M for the button

- **Docs errors** say "More info:" (a path to type) and then "> More Info: <url>". Replace both with the page's fix sentence and one `-#` link. S
- **Help:**
    - not-found opens the home panel with the 3 nearest matches;
    - a help page typed as a command (`ip!customcommands`) opens the panel, not 1,900 characters of raw markdown;
    - error pages are titled by their error, not "## Error";
    - links between pages are Details buttons or slash mentions, not `ip!help /errors/perm` to retype.

    S–M

- **Dead ends with an obvious next press:**
    - trivia's result: Another question;
    - "Nobody joined in time" and "Canceled": Post again;
    - `games.play.started`: a link to the game;
    - "A rematch was posted below": Go to the rematch;
    - the close DM: Open another ticket (link);
    - a partly failed `/send`: Keep editing with the failed channels.

    S each

### 2.7 Undo for the remaining one-tap losses (rule 10)

Autodelete's "🗑️ Rule deleted." with ↩️ Undo is the model. Missing:

- pinbottom Stop (deletes the text and design for good);
- deleting a saved reply or quote list by emptying a field (make it a **checkbox** "Delete this reply" in the form);
- autoban Remove words;
- speedrun Turn off (wipes the game; make it secondary and offer Turn back on);
- reminder Cancel (offer Undo, not "set a new one").

The slowmode Undo never expires: it should act only while the slowmode is still what it set. S each

### 2.8 Less noise: `silent`

Transcript copies, forum-post copies, ticket logs lines and pinbottom reposts are all sent as normal messages. Staff get a notification for every message written in every ticket, and pinbottom notifies everyone with "All messages" every time it reposts. Send them `silent` (already built). Let a pinbottom copy's mentions ping only on its first post after a save. `framework.md` 2.16 already says "yes for bulk notices". S

### 2.9 Live timestamps and pictures

- **Confirmations:** "-# Expires <t:…:R>". Today the limit is learned from "expired after 5 minutes". S
- **Purge's question:** "-# From @spammer (4) and @alice (1), oldest <t:…:R>". This is the one step with no undo. M
- **Userinfo:** "2 years ago 12 March 2024" runs together. Use "<t:R> · <t:D>". S
- **Galleries with alt text** instead of bare links or embeds: help screenshots (7 links on one page), the cube joke (imgur embed), inspirobot (attachment under a zero-width content). S–M
- **The autoban ban notice:**
    - the avatar as a thumbnail and the user ID in `-#`;
    - a red **Ban** when the ban failed;
    - after Unban, keep the card grey with "-# Unbanned by @admin <t:…:R>" and Ban again (today it is replaced by one line that loses the name, the word and the account age).

    M

### 2.10 Forms and choices

- **Remind me about this:** a radio group of presets (10 minutes, 1 hour, tomorrow, 1 week) beside the optional typed time. Also autocomplete on `/remindme when` that reads the time back ("2h → today 20:22"). M
- **`/slowmode` duration:** autocomplete with common values and the current one. S
- **`/minesweeper`:** difficulty and theme as choices, not one free-text option; a New board button. S–M
- **Settings home:** about 33 of 40 components with 10 areas, so 2 more fit. Decide now how area 13 fits, e.g. a "Needs fixing" card with an orange accent at the top and the rest below, and drop the Role buttons line's section since it has no state. S–M
- **Quickrank:**
    - an existing rank picked in Add goes to its Edit page instead of "Cancel, then Edit it";
    - the empty panel puts Add many and Add a rank together at the top;
    - the old ticket Rank button reuses the header menu's options (emoji, "Also gives").

    S each

- **Tickets:** the answer to the pre-ticket question goes inside the first card (with a design block for it), not as a separate message. M
- **Smaller ones:**
    - stats and award as cards (both break on phones);
    - `/diagnose` as one card per area with Open, private;
    - the same app-emoji X and O across tic tac toe's buttons and lines;
    - app emojis on the game picker's options;
    - a user command Apps → User info;
    - view source without the raw link, with Open in editor as a button.

    S each

## 3. Where the new features don't help

- **Color picker:** nothing in the bot stores a colour. Role buttons use Discord's four styles, and accents in designs belong to the website editor.
- **Overflow menus for frequent actions** (Edit, Close, Claim, Give rank, snooze, the builder's Earlier/Later). Also for "Jump to a topic", which has 20+ topics where the menu holds 8.
- **Selects instead of game buttons** (battleship aim, connect 4 columns): more taps.
- **Polls:** they can't go in a v2 message or close in seconds, so trivia and vote stay as they are.
- **Game boards as images:** a new upload per move, and the text is lost. Emoji boards are fine (rule 12).
- **Containers on one-line answers:** slowmode, send results, denials, stale notices (rule 6). The same goes for transcript copies and log lines: silent, not cards.
- **Pinging the player whose turn it is:** an edit can't notify, and a new message per move is noise.
- **A picture field in the Send and Edit forms** (one reviewer's idea): conflicts with the owner's decision that form uploads aren't used, since their links expire. It would only work if the bot re-uploaded the file, which is a separate decision.

## 4. Decisions for the owner

- Reply instead of the `@member, ` prefix (2.1). This changes every text-command answer.
- Rules in a collapsible instead of the Rules button (2.4). Collapsible is marked unstable in `discord-api-types`.
- Help categories: per-topic ⋯ (Details takes 2 taps) or no Open row at all (2.3).
- Give up confirmation: rule 10 asks for "Don't ask again" on every question. Is giving up exempt?
- `/spoiler`: retire it (the open checklist question). The reviewer recommends yes, since Discord's own Mark as spoiler covers the job.
- `/diagnose` private by default. It lists the bot's missing permissions to the whole channel today.
- One name for role buttons: "Role buttons", `/rolebuttons` and "A message with buttons" are all in use.

## 5. Wording slips for `plans/wording-review.md`

Found in passing, by area:

- **Colons joining clauses:**
    - framework: `requires.channelGone`, `notTextChannel`, `cantSee`, `cantSend`, `youCantSend`, `botManagerRole`, `design.*`, `tooLong`;
    - quickrank: `rankAlready`, `emojiTaken`, `nameTaken*`, `comma`, `kept`, `aboveMine`, `botCantGive`, `roleDeleted`, `aboveYours`, `cantReadTime`, `give.botMessage`, `give.onlyFirst`;
    - tickets: `panel.quietAbout`, `forumProblem`, `testFull`, `category.cantMake`, `logs.closedUnwritten`;
    - fun: `remindme.canceled`, `cantSnooze`, `late`, `time.noTimeZones`;
    - games: `lobby.forTwo`, `battleship.changed`, `randomWord.nobody`, `play.notBots`;
    - others: `msgtools.send.couldNotPost`, `autoban.join.couldNotBan`, `speedrun.panel.noSuchGame`, `channels.purge.tooFar`.
- **Semicolons:** `channels.send.pressWrite`, `customCommands` `saved` and the quote-list form, `games.circleGame.about`, `rockPaperScissors.about`.
- **"the bot", "mine":**
    - "the bot": `framework.design.onlyLinkButtons`, `design.unknownPart`, `fun.remindme.late`, `debug.diagnose.support`;
    - "mine": `panels.*.notMine`.
- **Commands written by hand (rule 13):**
    - quickrank: `howToGive`, `names`, `withRank`, `namesForm`, `give.onlyFirst` ("with `rank`");
    - `quickrank.docs.*` (`ip!quickrank`);
    - `help.panel.shared`, `help.pages.about`, `help.panel.notFound`;
    - `customCommands.panel.savedPanel`;
    - `debug.samples.useInertMenu`;
    - `autodelete.removed.restrict`.
- **Title case and old voice:**
    - title case: "More Info", "**Full Help**", "Give Up" (beside "Give up"), "Place Ship", "More Help", "< Back";
    - old voice: the old panel strings in `panels/strings.en.ts` (lines 70–127: "There was an error…", "does not exist", "Invalid URL. URL must…", no periods).
- **Missing-permission errors in four forms:** `channels.slowmode.needPermission`, `msgtools.edit/source/send.needPermission`, beside the framework's "You need the **X** permission to …".
- **Other slips:**
    - "Expected markdown | mentions | …, got oops";
    - "nobody has no run in Any%";
    - "is back to off";
    - "in 0.0 seconds";
    - "Ships left: @alice 0, @bob 0" after giving up;
    - "Restarting..." and "2 seconds, 218ms";
    - `spoiler.attach` says "image" for any file;
    - `channels.purge.pinnedKeptText` reads as if the command message were pinned;
    - "Shared by … from /help";
    - "any more" vs "anymore";
    - `fun.remindme.extendedDescription` quotes the removed "error in argument" error;
    - the checkers rules link to an outside http site;
    - paper soccer's "↗️" is drawn as an emoji while the other arrows are text.
