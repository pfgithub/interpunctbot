# Docs content, command by command

The improved docs for every command, by Stage C group (`plans/framework.md` 3.3), written to `plans/docs-style.md`. Command files aren't edited here because the ports are about to rewrite them: **each port copies its commands' entries into the new command definitions** (`docs.description`, `docs.usage`, argument `description`s, `docs.examples`, and the pages under "Pages"), and the final docs pass (DOC2) checks that they did.

Written 2026-12-11 (task DOC1) against `main` at `225824f`. Each entry was checked against the code and the scenario tests; where the code or a test was the source of an example's reply, the entry says which.

How to use an entry:

- **Summary** + **Description (rest)** = `docs.description` (the summary is its first sentence, which becomes the slash description).
- **Usage** = `docs.usage`. **Arguments** = each `arg.*({ description })`, and the slash option descriptions.
- **Examples**: add them to `src/docs/examples.ts` (recorded by the docs build), or to `docs.examples` with the real reply where recording isn't possible yet.
- **Common problems** = `docs.extendedDescription`.
- **Audit** says what's wrong today; it's the reason for the change, not text to copy.
- **Hard to document** lists behaviour that docs can't fix: product issues for the port (or the owner) to decide, not for the docs.

## Across all groups

Found while reading the site and `/help` as a user; none of these belong to one port.

- **Slash forms missing from command pages.** The site and `/help` label a command "text command only" when `slashFormOfTextCommand` has no entry for it. Two causes:
    - `collectSlashForms` (`src/SlashCommandManager.ts:1418`) maps a subcommand without an explicit `route` under its last word only: `/set prefix` is recorded as the text command `prefix`, so `set prefix` shows as text-only and `{Command|set prefix}` renders `ip!set prefix` even in `/help`. The same applies to every subcommand whose `route` is implicit.
    - libfancy slash commands (`/autodelete …`, `/remindme`, `/spoiler`, `/diagnose`, `/autopublish`) aren't linked to their text commands' docs pages, so `autodelete add`, `autodelete list`, `autodelete remove`, `remindme` and `spoiler` are labelled text-only although a slash form exists, and the slash-only ones (`/autodelete add textonly`, `/autopublish add`, `/diagnose`) have no page at all. The framework fixes both (one definition per command); until then the pages say less than the bot can do.
- **Hidden commands on the site.** Deprecated, removed, owner and test commands get pages (`/help/depricated/*`, `/help/removed/*`, `/help/owner/*`, `/help/test/*`) under "more" in the sidebar and in search. Recommendation: the framework's docs get a `hidden` flag (no page, not in lists, still answers `ip!help <name>` for the removed-command notices); "depricated" is misspelled in those paths, which matters only while they're public.
- **Screenshots** (`{Screenshot|https://i.imgur.com/…}`) show 2020–2021 Discord, reactions where buttons are now used, and old names. Recorded examples replace most of them; the entries below say which.
- **Category summaries** are one or two words ("games", "buttons", "creating tickets and stuff"). The `/help` overview (`src/commands/help.ts`) now has its own line per topic; each group's "Pages" section has a matching summary for its category page.
- **Usage placeholders** mix styles (`{Required|Time eg 15min}`, `{Required|@Who to ping}`, `Category%`, `Position#`, `[guild_id]`): the entries use short nouns.

## The "every command has an example" check

Not built in the old router (it would fail for most commands today, and they're all about to be rewritten). Proposal for the framework, where it ratchets on its own because only ported commands are checked:

1. **Where examples live:** in the command definition, `docs.examples: DocsExample[]` (today's `src/docs/examples.ts` shape: `setup`, `slash`, `text`, `messagesBefore`, `asMember`, no reply text). `docs-examples.test.ts` collects them from the framework registry instead of the separate file, runs each against the bot and records the reply, so a recorded example can't drift and a broken one fails CI. Hand-written `{ in, out }` examples stay allowed only for what the harness can't record (a game in progress, a DM).
2. **The check:** a unit test over the framework registry (`tests/unit/framework/docs.test.ts`) that fails when a command that isn't `docs.hidden`:
    - has no example (`docs.examples.length === 0`);
    - has a summary (description's first sentence) over 100 characters, without a final period, or with markup (`{`);
    - has an argument without a description, or one over 100 characters;
    - has a usage placeholder not matching an argument name (catches `{Required|Time eg 15min}` drift).
3. **Exceptions** are explicit: `docs.examples: "none"` with a `reason` (owner-only, needs a second account), listed in the test's output so they stay visible.
4. **Old-router commands are exempt** until D1 deletes the router; by then every command is a framework command and the check covers everything. The final docs pass (DOC2) turns `"none"` exceptions into a short reviewed list.
5. Pages (`docsPages`) get the link checker they already have; no example requirement.

## G1 autodelete & autopublish

### Pages

**`/help/autodelete`** — rewrite.

- Title: Autodelete
- Summary: Delete messages automatically by channel, user, role or prefix
- Note for the port: the `{CmdSummary|autodelete add channel}` lines below assume the port names the add variants after their slash paths (`autodelete add channel|prefix|user|role|textonly`). Today those are libfancy-only, so `{Command|…}`/`{CmdSummary|…}` can't point at them; if the port keeps one text command `autodelete add`, replace the five lines with `{CmdSummary|autodelete add}`.

```dg
{Title|Autodelete}
Autodelete rules make {Interpunct} delete messages a set time after they're sent. Use them for a channel that clears itself, to tidy up another bot's replies, or to keep a media channel free of chatter. A rule can cover every message in a channel, every message from one user or from members with a role, every message that starts with some text, or messages without links or files in a channel.

{Heading|Set it up}
1. Give {Interpunct} the Manage Messages permission in the channels the rule will cover (Server Settings → Roles, or the channel's permissions).
2. Add a rule with {Command|autodelete add channel}, {Command|autodelete add user}, {Command|autodelete add role}, {Command|autodelete add prefix} or {Command|autodelete add textonly}, and say how long to wait, like 10s, 5m or 1h.
3. Check your rules with {Command|autodelete list}. Each rule has a number.
4. To stop a rule, use {Command|autodelete remove} with its number.

For example, to make {Channel|3s-delete} clear itself, add a channel rule for {Channel|3s-delete} with the time 3s. To delete {Atmention|Mee6}'s messages after 10 seconds, add a user rule for {Atmention|Mee6} with the time 10s.

{Heading|What members see}
Their messages disappear after the time, with no notice. Members with Manage Messages in the channel can keep a message by putting {Code|\{\{DoNotDelete\}\}} in it. A message that is pinned before its time is up is kept.

{Heading|Commands}
{CmdSummary|autodelete add channel}
{CmdSummary|autodelete add user}
{CmdSummary|autodelete add role}
{CmdSummary|autodelete add prefix}
{CmdSummary|autodelete add textonly}
{CmdSummary|autodelete list}
{CmdSummary|autodelete remove}
{CmdSummary|autopublish add}

{Heading|Common problems}
- Nothing is deleted: {Interpunct} needs Manage Messages in that channel. If it's missing for a few minutes, the rule pauses in that channel and {Command|autodelete list} shows it as paused. Give {Interpunct} Manage Messages again and the rule resumes by itself with the next matching message.
- Old messages stay: a rule only deletes messages sent after you add it.
- A user, role or prefix rule deletes in every channel. To limit a rule to one channel, use a channel rule.
- Messages that were already waiting to be deleted are still deleted after you remove a rule.
- "This server has reached its autodelete limit": a server can have 30 rules (autopublish rules count too). Remove the ones you don't use, or ask on the support server: {Link|https://interpunct.info/support}
```

**`/help/autodelete/add/channel`, `/add/prefix`, `/add/user`, `/add/role`** — these are `addHelpDocsPage` command pages, not guide pages: they become the command pages of the variants below (text in the Commands entries). Keep the paths.

**`/help/autodelete/add/textonly`** — new command page for the textonly variant (today it has none; the text form's errors link to `/help/autodelete/add/channel`, channelmanagement.ts:479).

**`/help/autodelete/add/counting`** — delete: no command creates a counting rule (the text enum has no `counting`, channelmanagement.ts:450; no slash form) and the rule type does nothing (index.ts:933-938 `// TODO counting`).

### Commands

#### `autodelete add` · `/autodelete add` (group) — `/help/autodelete/add`

- **Summary:** Add a rule that deletes certain messages a set time after they're sent.
- **Description (rest):** "Pick what the rule covers: every message in a channel, from a user, from members with a role, starting with some text, or without links or files in a channel. A server can have 30 rules. The text form takes the time first, then the kind of rule: {Command|autodelete add} 10s channel {Channel|general}. Who can use it: the slash form needs Manage Server (or the bot manager role) and Manage Messages; the text form needs Manage Server (or the bot manager role) and Manage Channels, and {Interpunct} needs Manage Messages in the channel where you use the command."
- **Usage:** `autodelete add {Required|duration} {Required|channel, user, role, prefix or textonly} {Required|target}`
- **Arguments:** (see the variants)
- **Examples:** see the variants.
- **Common problems:** "This server has reached its autodelete limit (30)" → remove unused rules with {Command|autodelete remove}, or ask on the support server.
- **Audit:**
    - Summary "create an autodelete rule. autodelete rules will…" is lowercase and repeats the name.
    - Usage `{Enum|prefix|user|channel|role}` omits `textonly`, which the parser accepts (channelmanagement.ts:450); `{Duration}` placeholder renders "duration eg. 10h 5min", not a noun.
    - `extendedDescription` lists UsageSummary for prefix/user/channel/role only: no textonly, and the counting page is orphaned.
    - Who can use it is wrong/incomplete: perms say "Manage Channels + manage_bot, bot Manage Messages", but the bot check is in the channel the command is typed in, not the target channel (NewRouter.ts:351-360 checks `info.myChannelPerms`); the slash forms check something else entirely (Manage Server-or-role + Manage Messages, fancy add/channel.ts:58-80).
    - No examples.

#### `autodelete add {duration} channel` · `/autodelete add channel` — `/help/autodelete/add/channel`

- **Summary:** Delete every message in a channel a set time after it's sent.
- **Description (rest):** "This includes messages from bots, webhooks and {Interpunct} itself. The channel can be a text channel or a voice channel's chat. {Interpunct} needs Manage Messages in that channel."
- **Usage:** `autodelete add {Required|duration} channel {Required|channel}`
- **Arguments:**
    - `channel` — The channel to delete messages in (a text channel or a voice channel's chat)
    - `time` — How long after a message is sent to delete it, like 10s, 5m or 1h
- **Examples:**
    - `autodelete add 1s channel #auto` → "@you, ✅ These types of messages will be automatically deleted after 1 second.\n> To remove this rule, `ip!autodelete remove 1`" (from tests/scenarios/autodelete.test.ts:64)
    - `/autodelete add channel channel:#auto time:1s` → "These types of messages will be automatically deleted after 1 second.\n> To remove this rule, `ip!autodelete remove 1`" (public) (from tests/scenarios/slash-commands.test.ts:314)
- **Common problems:** "Interpunct needs permission to MANAGE_MESSAGES in #channel" (slash) → give it Manage Messages there, and check the channel's permission overrides.
- **Audit:**
    - Page summary "create an autodelete rule to remove all messages in a certain channel" is lowercase; no description, no example.
    - Slash description "Automatically remove messages in a channel after a certain time period" is wordy and doesn't start with a verb that says the result; slash `time` option "How long until the message gets removed?" is a question with no format; `channel` option doesn't say voice chats work.
    - Usage `{Channel|the-channel}` and `{Duration}` placeholders are not short nouns.
    - The confirmation always says `ip!autodelete remove N`, even with another prefix or from the slash form (fancy add/channel.ts:128, channelmanagement.ts:514).

#### `autodelete add {duration} prefix` · `/autodelete add prefix` — `/help/autodelete/add/prefix`

- **Summary:** Delete messages that start with certain text, in every channel, after a set time.
- **Description (rest):** "The text must match exactly, including upper and lower case. Use it to remove links from a site, like https://tenor.com/. {Interpunct} needs Manage Messages in the channels where those messages are sent."
- **Usage:** `autodelete add {Required|duration} prefix {Required|text}`
- **Arguments:**
    - `prefix` — The text the messages start with, like https://tenor.com/ (upper and lower case must match)
    - `time` — How long after a message is sent to delete it, like 10s, 5m or 1h
- **Examples:**
    - `autodelete add 1s prefix https://tenor.com/` → "@you, ✅ These types of messages will be automatically deleted after 1 second.\n> To remove this rule, `ip!autodelete remove 1`" (from tests/scenarios/autodelete.test.ts:87)
- **Audit:**
    - Page example output "…after 1 second.\nNIY\nExample of a message that will be removed: …" is invented; the real reply has the `ip!autodelete remove` line (channelmanagement.ts:511-517).
    - Nowhere says it applies in every channel, or that the match is case-sensitive (`startsWith`, index.ts:927-930).
    - The guide's "Autodelete rules set to <1 second will PM the user of the deleted message" is false: nothing DMs anyone (index.ts:954-1001; autodeletePause.ts:14 "No DMs to anyone").
    - Slash: the bot check is server-wide Manage Messages, not per channel (fancy add/prefix.ts:70-79); the error text "Check:\n- Interpunct has permission to manage messages" is a one-item checklist.

#### `autodelete add {duration} user` · `/autodelete add user` — `/help/autodelete/add/user`

- **Summary:** Delete every message from one user or bot, in every channel, after a set time.
- **Description (rest):** "Use it to clean up another bot's replies, like {Atmention|Mee6}'s. {Interpunct} needs Manage Messages in the channels where that user posts."
- **Usage:** `autodelete add {Required|duration} user {Required|user}`
- **Arguments:**
    - `user` — The user or bot whose messages to delete
    - `time` — How long after a message is sent to delete it, like 10s, 5m or 1h
- **Examples:**
    - `autodelete add 10s user @Mee6` → reply: not recorded; add to src/docs/examples.ts (same confirmation text as the channel rule, channelmanagement.ts:511-517).
- **Audit:** page summary lowercase, no example; doesn't say "every channel"; slash `user` option "User to delete messages from" is fine but lacks "or bot".

#### `autodelete add {duration} role` · `/autodelete add role` — `/help/autodelete/add/role`

- **Summary:** Delete every message from members with a role, in every channel, after a set time.
- **Description (rest):** "Webhook messages have no roles, so a role rule never deletes them. {Interpunct} needs Manage Messages in the channels where those members post."
- **Usage:** `autodelete add {Required|duration} role {Required|role}`
- **Arguments:**
    - `role` — The role whose members' messages to delete
    - `time` — How long after a message is sent to delete it, like 10s, 5m or 1h
- **Examples:**
    - `autodelete add 1s role @muted` → reply: not recorded; add to src/docs/examples.ts (test tests/scenarios/autodelete.test.ts:115 checks the deletes, not the reply).
- **Audit:** slash description has the typo "certian" (fancy add/role.ts:19); slash option "Role to delete messages from people who have" is awkward; `autodelete list` prints a role rule as "Remove messages from user <@&role>" (channelmanagement.ts:280).

#### `autodelete add {duration} textonly` · `/autodelete add textonly` — `/help/autodelete/add/textonly` (new)

- **Summary:** Delete messages without links, files or embeds in a channel after a set time.
- **Description (rest):** "Use it to keep a media channel for media: a message is kept if it has an attachment, an embed or a button, or contains http:// or https://. Messages from bots are never deleted by this rule. {Interpunct} needs Manage Messages in that channel."
- **Usage:** `autodelete add {Required|duration} textonly {Required|channel}`
- **Arguments:**
    - `channel` — The channel to delete text-only messages in
    - `time` — How long after a message is sent to delete it, like 10s, 5m or 1h
- **Examples:**
    - `autodelete add 1s textonly #auto` → reply: not recorded; add to src/docs/examples.ts (behaviour pinned in tests/scenarios/autodelete.test.ts:127).
- **Audit:**
    - No docs page and not in the text usage enum, though both forms accept it (channelmanagement.ts:450, 477-488).
    - Slash description "…that do not have any attachments or links" omits embeds/buttons and the time; text form's usage errors link to `/help/autodelete/add/channel` (channelmanagement.ts:479).
    - `autodelete list` prints "Remove text-only messages in #x" without the time (channelmanagement.ts:287-289).
    - Bot messages are skipped (index.ts:912) — undocumented.

#### `autodelete list` · `/autodelete list` — `/help/autodelete/list`

- **Summary:** List this server's autodelete and autopublish rules, with their numbers.
- **Description (rest):** "Each line shows the rule's number (for {Command|autodelete remove}), what it deletes, and the channels where it's paused because {Interpunct} lacks Manage Messages. The list is posted in the channel for everyone to see. Who can use it: Manage Server or the bot manager role; the text form also needs Manage Channels."
- **Usage:** `autodelete list`
- **Arguments:** none
- **Examples:**
    - `autodelete list` → "@you, Autodelete Rules:\n`ip!autodelete remove 1` - Remove messages in #auto after 1 second\n`ip!autodelete remove 2` - Remove messages starting with !! after 5 minutes" (from tests/scenarios/autodelete.test.ts:194)
    - `/autodelete list` → "Autodelete Rules:\n(Remove with /autodelete remove)\n1 - Remove messages starting with !! after 5 minutes\n2 - Remove messages in #auto after 1 second" (from tests/scenarios/slash-commands.test.ts:431)
    - paused rule → "…after 1 second\n ⏸ Paused in #auto: inter·punct needs the **Manage Messages** permission there. It resumes by itself with the next matching message once it has it." (from tests/scenarios/autodelete-permissions.test.ts:127)
- **Audit:**
    - Summary "list all autodelete rules on this server" lowercase; no examples; doesn't mention autopublish rules or paused channels.
    - Text and slash forms need different permissions (text: Manage Channels + manage_bot, channelmanagement.ts:305; slash: manage_bot only, fancy list.ts:42-57) and format lines differently.
    - An empty list replies just "Autodelete Rules:" (channelmanagement.ts:322-338, fancy list.ts:62-79).
    - Autopublish rules print the raw channel id: "Automatically publish messages in #123…" (channelmanagement.ts:263), visible in the slash-commands.test.ts:590 snapshot as `#<channel:news>`.

#### `autodelete remove` · `/autodelete remove` — `/help/autodelete/remove`

- **Summary:** Remove an autodelete or autopublish rule by its number.
- **Description (rest):** "Find the number with {Command|autodelete list}; the slash form also suggests your rules as you type. Messages already waiting to be deleted are still deleted. Who can use it: Manage Server or the bot manager role; the text form also needs Manage Channels."
- **Usage:** `autodelete remove {Required|rule number}`
- **Arguments:**
    - `rule` — The rule's number from autodelete list
- **Examples:**
    - `autodelete remove 1` → "@you, ✅ Autodelete rule removed" (from tests/scenarios/autodelete.test.ts:214)
    - `/autodelete remove rule:2` → "✓ Removed rule"; again → "× Error: Could not find rule 2?" (from tests/scenarios/slash-commands.test.ts:441-448)
- **Common problems:** "Autodelete rule not found?" → the number is wrong or the rule was already removed; check {Command|autodelete list}.
- **Audit:**
    - Usage `autodelete remove #` uses a symbol, not a placeholder; summary lowercase with markup.
    - Not said that pending deletes still happen (Database.ts:424-430 removes the rule only; queued `delete_message` events stay).
    - Slash option description "Which rule?" is a question with no format.
    - Text and slash replies differ ("Autodelete rule removed" vs "✓ Removed rule"; "Autodelete rule not found? `ip!autodelete list`" vs "Could not find rule N?").

#### slash only · `/autopublish add` — `/help/autopublish/add` (new; no docs page today)

- **Summary:** Publish every new message in an announcement channel automatically.
- **Description (rest):** "{Interpunct} publishes each new message in the channel to the servers that follow it; messages someone already published are skipped. The rule shows in {Command|autodelete list}; stop it with {Command|autodelete remove}. Who can use it: Manage Server (or the bot manager role) and Manage Messages. {Interpunct} needs Manage Messages in that channel."
- **Usage:** slash only.
- **Arguments:**
    - `channel` — The announcement channel to publish messages from
- **Examples:**
    - `/autopublish add channel:#news` → "These types of messages will be automatically published .\n> To remove this rule, `ip!autodelete remove 1`" (public) (from tests/scenarios/slash-commands.test.ts:531)
    - `/autopublish add channel:#general` → "× Error: The selected channel is not an announcements channel" (from tests/scenarios/slash-commands.test.ts:521)
- **Audit:**
    - No docs page and not on any category page.
    - Option description "Channel to delete messages in" is wrong (fancy autopublish/add.ts:23).
    - Reply has a stray space before the period and points at a text command (`ip!autodelete remove`); the limit error says "autoact limit" (add.ts:106).
    - There is no `autopublish list`/`remove`: users must know to use autodelete's.

**Not documented for users (hidden/debug/removed)**

- `autodelete restrict` (`/help/autodelete/restrict`): stub, always replies "Not implemented yet" (channelmanagement.ts:532-534). Hide from docs; delete the page.
- `autodelete bypass` (`/help/autodelete/bypass`): stub, "Not implemented yet" (channelmanagement.ts:551-553). Hide; move its one true fact ({{DoNotDelete}}) to the guide page (done above).
- `/help/autodelete/add/counting`: page for a rule no command can create. Delete.
- `setautodeletelimit` (G11, bot owner only): keep hidden.

### Hard to document (product issues)

- Text and slash forms of every autodelete command need different permissions: text needs Manage Channels + Manage Server-or-role (channelmanagement.ts:293-296), slash needs Manage Server-or-role + Manage Messages for add (fancy add/channel.ts:58-80) and only Manage Server-or-role for list/remove. One sentence can't describe "who can use it".
- The text form checks the bot's Manage Messages in the channel where the command is typed, not the rule's channel (NewRouter.ts:351-360); the slash prefix/user/role forms check server-wide Manage Messages only (fancy add/prefix.ts:70). A rule can be accepted and then never work.
- `{Command|autodelete …}` renders as the text form even in `/help`, because libfancy slash commands aren't in `slashFormOfTextCommand` (SlashCommandManager.ts:1418-1432); see the `/help command:autodelete` snapshot (slash-commands.test.ts.snap:24-26 shows `@inter·punct autodelete add …`).
- Every confirmation hard-codes `ip!autodelete remove N` (channelmanagement.ts:514, fancy add/*.ts, autopublish/add.ts:118), wrong for servers with another prefix and for slash users.
- `/autodelete remove` autocomplete lists the server's rules to anyone, with no permission check (fancy remove.ts:138-170).
- Libfancy errors: "You need permission to MANAGE_GUILD or have <@&> to use this command." when no bot manager role is set (empty mention, slash-commands.test.ts:368); duration errors read "error in argument [missing number]: missing number" (slash-commands.test.ts:409).
- Rules can't be edited, only removed and re-added; the 30-rule limit (Database.ts:380) counts autopublish rules.
- `restrict`/`bypass` are documented commands that do nothing, while the data model already has `apply_roles` (index.ts:940-952) that no command can set.
- The `counting` rule type is listed, printed and stored but never matches (index.ts:933-938).
- A rule pausing (autodeletePause.ts) tells nobody; admins only find out from `autodelete list`.
- Autopublish shares autodelete's commands, limit and wording ("These types of messages…", "autoact limit"), so it reads as an afterthought.

## G2 button games (with B2.1 rock paper scissors, B2.3)

### Pages

**`/help/games`**: title "Games"; summary: "Games members play in a channel with buttons, alone or against each other".

```dg
{Title|Games}

{Interpunct} has games your members play right in a channel. Most are for two players: one member starts a game, and someone else joins it with a button.

{Heading|How to play}
1. Start a game, for example {Command|connect4}. {Interpunct} posts a message with Join Game and Cancel buttons (and Rules for most games).
2. Someone else presses Join Game. To try a game alone, press Join Game yourself, then Play against yourself.
3. Take turns pressing the buttons on the board. Only the player whose turn it is can move or give up.
4. Before anyone joins, the member who started the game can press Cancel.

A game keeps working for 90 days after its last button press. After that, its buttons say the game no longer exists.

{Heading|Two-player games}
{CmdSummary|tictactoe}
{CmdSummary|connect4}
{CmdSummary|checkers}
{CmdSummary|ultimatetictactoe}
{CmdSummary|infinitetictactoe}
{CmdSummary|papersoccer}
{CmdSummary|circlegame}
{CmdSummary|rock_paper_scissors}

{Heading|Games for the whole channel}
{CmdSummary|trivia}
{CmdSummary|randomword}

{Heading|Single-player}
{CmdSummary|goi}

{Heading|Turning games off}
Games are on by default. {Command|fun} turns games and fun commands off for the whole server.

{Heading|Common problems}
- "This button is no longer active.": the game has moved on since those buttons were drawn. Use the buttons on the game's current message.
- "It's not your turn" or "You can't do that.": wait for the other player to move.
- "Fun is not allowed on this server.": an admin turned games off with {Command|fun}.
- Trivia needs Add Reactions and Manage Messages in the channel, and goi needs Use External Emojis.
```

Notes: `{CmdSummary|rock_paper_scissors}` only works once the ported command is registered under that name; until then drop the line (libfancy commands have no docs entry). Battleship stays off the page until it's playable (B2.3). Calculator moves to `/help/fun` (it isn't a game).

### Commands

#### `tictactoe` · `/play tictactoe` — `/help/fun/tictactoe`

- **Summary:** Start a game of tic tac toe against another member.
- **Description (rest):** Get three in a row (across, down or diagonally) to win; a full board with no three in a row is a tie. The text form also answers to ttt and tic tac toe.
- **Usage:** `tictactoe`
- **Arguments:** none
- **Examples:**
    - `tictactoe` → "@alice is starting a game of Tic Tac Toe" with Join Game and Cancel buttons (from tests/scenarios/buttons-panels.test.ts)
    - after a win → "@alice won! (Three in a row). Players: X @alice, O: @bob" (from tests/scenarios/buttons-panels.test.ts)
- **Audit:** The example is a screenshot. Not documented: there's no Rules button (unlike the other games), only the current player can give up (tictactoe.ts:933-941), and none of the 7 aliases (tictactoe.ts:1134-1140) are mentioned, including the broken one "tick tack toâ€™" (mojibake, tictactoe.ts:1139). The extended text "try to make 3 in a row on your turn" is fine but says nothing about joining.

#### `connect4` · `/play connect4` — `/help/fun/connect4`

- **Summary:** Start a game of connect 4 against another member.
- **Description (rest):** Press a column number to drop your piece. Get 4 in a row in any direction, including diagonally, to win.
- **Usage:** `connect4`
- **Arguments:** none
- **Examples:**
    - `connect4` → "@alice is starting a game of Connect 4" with Join Game, Cancel and Rules buttons (from tests/scenarios/button-games.test.ts)
    - Rules → "Try to get 4 in a row in any direction, including diagonal." (only you see it) (from tests/scenarios/button-games.test.ts)
- **Audit:** The example is a screenshot. Wording mixes "connect4" and "connect 4". The win line reads "@alice won! (Won!)" (from the test), which repeats itself.

#### `checkers` · `/play checkers` — `/help/fun/checkers`

- **Summary:** Start a game of checkers against another member.
- **Description (rest):** Capture all your opponent's pieces to win. On your turn, press the number of the piece to move, then an arrow for the direction. The Rules button links to the full rules.
- **Usage:** `checkers`
- **Arguments:** none
- **Examples:**
    - after joining → "**Checkers** / === @alice's turn ===" with the board, numbered piece buttons and arrow buttons (from tests/scenarios/button-games.test.ts)
    - Give Up → "=== @alice won! (Other p. gave up) ===" (from tests/scenarios/button-games.test.ts)
- **Audit:** The example is a screenshot. The rules link is http (tictactoe.ts:2224 and the docs). How to move (number, then arrow) isn't explained. The end text is cut short to "Other p. gave up".

#### `ultimatetictactoe` · `/play ultimatetictactoe` — `/help/fun/ultimatetictactoe`

- **Summary:** Start a game of ultimate tic tac toe: nine small boards inside one big one.
- **Description (rest):** On your turn, pick a board (if you have a choice), then a square on it. Three in a row on a small board wins that board, and three won boards in a row win the game. The square you play on decides which board your opponent plays on next. The text form also answers to uttt and ultimate tic tac toe. {Link|https://mathwithbaddrawings.com/2013/06/16/ultimate-tic-tac-toe/|Full rules with pictures}
- **Usage:** `ultimatetictactoe`
- **Arguments:** none
- **Examples:**
    - after joining → "**Ultimate Tic Tac Toe** / @alice's turn (❎)" with board buttons 1–9 (from tests/scenarios/button-games.test.ts)
    - Rules → the four rules and a More Help link button to this page (from tests/scenarios/button-games.test.ts)
- **Audit:** The extended text says "The square you play on determines which square your opponent must play on"; it decides the board (the in-game rules, tictactoe.ts:1971, say "board"). There's a screenshot inside the description and another as the example. It has 12 aliases. The `{CmdSummary|ultimate tictactoe}` on /help/games uses an alias.

#### `infinitetictactoe` · `/play infinitetictactoe` — `/help/fun/infinitetictactoe`

- **Summary:** Start a game of tic tac toe on an endless board against another member.
- **Description (rest):** Get three in a row to win. You can only play in the 3×3 area around the last move, and the square you play on becomes the center for the next turn. There is no Give Up button. The text form also answers to ittt.
- **Usage:** `infinitetictactoe`
- **Arguments:** none
- **Examples:**
    - `infinitetictactoe` → "@alice is starting a game of ∞ **Infinite Tic Tac Toe**" with Join Game, Cancel and Rules buttons (from tests/scenarios/button-games.test.ts)
    - Rules → "Try to get three in a row. The place you go becomes the center for next turn." (from code: src/commands/fun/buttongames/infinite_tictactoe.ts:71)
- **Audit:** "Play a game of infinitetictactoe." and "To play infinitetictactoe, try to win." say nothing, and there's no example. The missing Give Up button isn't documented.

#### `papersoccer` · `/play papersoccer` — `/help/fun/papersoccer`

- **Summary:** Start a game of paper soccer against another member.
- **Description (rest):** Move the ball one step at a time with the arrow buttons. One player wins by reaching the top of the board, the other the bottom; the Rules button says who plays toward which end. You can't move along a line that's already drawn. Landing where a line already is gives you another move, and getting the ball stuck loses. The text form also answers to paper football, soccer and football.
- **Usage:** `papersoccer`
- **Arguments:** none
- **Examples:**
    - after joining → "@alice's turn" with arrow buttons, Rules and Give Up (from tests/scenarios/button-games.test.ts)
    - Bob presses Give Up → "@alice won." (from tests/scenarios/button-games.test.ts)
- **Audit:** "Get the ball into the opponent's goal" doesn't match the game, which plays to the top or bottom edge (tictactoe.ts:1592-1601). The "you get stuck, you lose" rule is missing. `{Command|paper football}` links an alias. The in-game rules say "wins win by" (tictactoe.ts:1599, typo).

#### `circlegame` · `/play circlegame` — `/help/fun/circlegame`

- **Summary:** Start a circle game: take turns removing circles, and whoever takes the last one wins.
- **Description (rest):** The board has rows of 1 to 5 circles. On your turn, take circles from one row: the number on a button is how many you take. The text form also answers to circle game.
- **Usage:** `circlegame`
- **Arguments:** none
- **Examples:**
    - `circlegame` → "@alice is starting a circle game" (from tests/scenarios/button-games.test.ts)
    - after joining → "It's your turn @alice / Try to be the last player to take a circle." (from tests/scenarios/button-games.test.ts)
    - a win → "@alice won! (Took the last circle). Players: @alice, @bob" (from tests/scenarios/button-games.test.ts)
- **Audit:** "Play a game of circlegame." doesn't say what the game is. No rules anywhere (no Rules button). The example is a screenshot.

#### slash only · `/play rock_paper_scissors` — (no docs page; suggest `/help/fun/rock_paper_scissors`)

- **Summary:** Start a game of rock paper scissors; the first member to press a button plays against you.
- **Description (rest):** Both players pick rock, paper or scissors with the buttons. Picks stay hidden (the message shows only Ready or Not Ready) until both players have picked, and you can't change yours. You need a second member: you can't play against yourself, and the game can't be canceled. It works even when fun is turned off with {Command|fun}.
- **Usage:** slash only, no arguments
- **Arguments:** none
- **Examples:**
    - start → "**Rock Paper Scissors** / Player p1: @you, _Not Ready_ / Player p2: _Press a button below to join_" (from code: src/fancy/user/persistent/rock_paper_scissors.ts:71-90,145-153). Reply not recorded in a test; add to src/docs/examples.ts.
    - result → "@bob's rock smashes @alice's scissors to bits. @bob wins." (from code: rock_paper_scissors.ts:42-66)
    - tie → "Tie. @alice and @bob's rocks refuse to fight eachother. No one wins." (from code: rock_paper_scissors.ts:22-37)
- **Audit:** The description "Play a game of rock paper scissors" (rock_paper_scissors.ts in commands/play) has no period. It has no docs page or help entry and isn't on /help/games. There's no scenario test. Replies say "Player p1:" (internal names) and "eachother" (typo). It ignores the fun setting (libfancy has no fun check).

#### `goi` · `/play goi` — `/help/fun/goi`

- **Summary:** Play a text version of Getting Over It with Bennett Foddy on your own.
- **Description (rest):** Press the arrows to climb. Each move has a random outcome, and the last five things that happened show on the message. Only the member who started the game can press its buttons. inter·punct needs Use External Emojis in the channel.
- **Usage:** `goi`
- **Arguments:** none
- **Examples:**
    - `goi` → "**Getting Over It with Bennett Foddy**" with ← ↑ → buttons (from tests/scenarios/button-games.test.ts)
    - someone else presses a button → "This isn't your game - make your own." (only they see it) (from tests/scenarios/button-games.test.ts)
- **Common problems:** "I need permission to `use external emojis` here to play goi" → give inter·punct Use External Emojis in that channel (tictactoe.ts:3010-3015).
- **Audit:** It never says it's single-player or what the buttons do. The permission it needs isn't documented. It isn't on /help/games.

#### `calculator` (text only) — `/help/test/calculator` (suggest `/help/fun/calculator`)

- **Summary:** Post a calculator you use with buttons.
- **Description (rest):** It does + − × ÷ and powers (xʸ); ± changes the sign, ⌫ deletes a digit and AC clears. Anyone in the channel can press its buttons. (Change this sentence to "Only you can press its buttons." when G2 adds the player check.)
- **Usage:** `calculator`
- **Arguments:** none
- **Examples:**
    - `calculator` → a "0" display with number and operator buttons; pressing 1 2 + 3 = shows "12 + 3", then "+ 3 = 15" (from tests/scenarios/button-games.test.ts)
    - 1 ÷ 0 = → "÷ 0 = Infinity" (from tests/scenarios/button-games.test.ts)
- **Audit:** The description is just "calculator". The docs path is under /help/test, but /help/fun links it. KNOWN BUG: anyone can press the buttons (button-games.test.ts "anyone can press the buttons"; owner decision: G2 fixes it and adds a slash form). No slash form today.

**`/play` (slash group)**: the group description "Play a game" → "Play a game in this channel." Each subcommand takes its description from the command's summary above.

#### Not documented for users (hidden/debug/removed)

- `battleship` (`/help/fun/battleship`, alias bs): only board setup works. The Ready button does nothing (battleship.ts:348-362), and "To play battleship, try to win." is misleading. Recommendation: hide from /help and the website until B2.3 makes it playable, then document it with its slash form.
- `spooky` (`/help/test/spooky`): a debug "Boo!" button that opens a sample select menu (tictactoe.ts:304-361). It's blocked by fun and visible in help. Recommendation: hide from docs, or delete.
- `help2` (`/help/test/help2`): a placeholder menu of inert category buttons (tictactoe.ts:404-456). Recommendation: hide from docs (G11 help work can replace it), or delete.

### Hard to document (product issues)

- The calculator has no player check: anyone can press anyone's calculator (tictactoe.ts:1914-1930; button-games.test.ts:776). The docs have to say "anyone can press", which reads like a bug.
- Battleship is listed in help but can't be played (battleship.ts:348-362).
- Infinite tic tac toe has no Give Up or Cancel once someone joins (button-games.test.ts "there is no give up button"), so an abandoned game just sits there.
- The same situation gives different errors in different games: a move out of turn is "It's not your turn" (tic tac toe, paper soccer, circle game) or "You can't do that." (connect 4, checkers, ultimate). Give Up out of turn is "It's not your turn" in connect 4 but "You can't do that." in checkers and ultimate (button-games.test.ts:241-345).
- Rules are a button in most games, missing in tic tac toe and circle game, and part of the docs only for some games. Players can't count on finding rules in one place.
- Rock paper scissors can't be canceled or played alone, and it ignores the fun setting (persistent/rock_paper_scissors.ts). The fun setting also doesn't stop games that were already posted (button clicks aren't gated), so "Fun is turned off" doesn't mean games stop.
- Battleship and calculator are text only, while every other game is under the slash games group (SlashCommandManager.ts:1022-1042).
- One text-command alias is mojibake: "tick tack toâ€™" (tictactoe.ts:1139).

## G3 panels & button roles

### Pages

**`/help/buttons`**: title "Buttons"; summary: "Buttons that give members a role, and panels of buttons".

```dg
{Title|Buttons}

{Interpunct} posts buttons that members press to get a role, and lets you build panels: a message with your own text and buttons that give roles or open links.

{Heading|Post a single role button}
1. Check that {Interpunct} has Manage Roles and that its highest role is above the role (Server Settings → Roles).
2. In the channel, run {Command|grantrolebtn} with the button's text and the role. You need Manage Server (or the bot manager role) and Manage Roles.
3. Members press the button to get the role, and press it again to remove it.

{Heading|Build a panel}
1. Run {Command|newpanel}. {Interpunct} posts an editor that only you can use.
2. Press Edit next to Content to write the message, and Edit next to Buttons to add buttons. For each button, set its text, emoji, color and action: Nothing, Role or Link.
3. When the editor asks for a role or an emoji, answer with {Command|giverole} or {Command|giveemoji}.
4. Press Save Panel, then Save to Server (needs Manage Server or the bot manager role) or Save for Yourself, and name it.
5. Press Send: the editor message turns into the panel.
Later, {Command|sendpanel} sends a saved panel again, and {Command|editpanel} opens one to change it.

{CmdSummary|grantrolebtn}
{CmdSummary|newpanel}
{CmdSummary|editpanel}
{CmdSummary|sendpanel}
{CmdSummary|giverole}
{CmdSummary|giveemoji}

{Heading|What members see}
Pressing a role button gives or removes the role, and only the member who pressed it sees the answer: "Given role @role. Press the button again to undo."

{Heading|Common problems}
- "I can't give that role: it isn't below my highest role.": move {Interpunct}'s role above that role in Server Settings → Roles.
- A member presses the button and gets "There was an error giving you the role": {Interpunct} has lost Manage Roles, or the role is now above {Interpunct}'s highest role.
- Sending a panel says "You do not have permission to give people @role": you need Manage Roles, and your highest role must be above every role the panel gives.
- "Fun is not allowed on this server.": the panel commands are off because fun is turned off. An admin can turn it back on with {Command|fun}.
- To take a button or panel down, delete its message. Saved panels can't be deleted yet.
```

Audit of the current page: the body's title is `{Title|Games}` (tictactoe.ts:27), there are no setup steps, nothing on permissions, summary is "buttons", and the line break in "roles\nand other things" is a hard wrap.

### Commands

#### `grantrolebtn` · `/button role` — `/help/buttons/grantrolebtn`

- **Summary:** Post a button that gives members a role, and removes it when they press it again.
- **Description (rest):** The message holding the button has no text; add some with {Command|editmsg}. As well as Manage Server or the bot manager role, you need Manage Roles, and your highest role must be above the role. {Interpunct} needs Manage Roles, and its highest role must be above the role too. In the text form, the button text is one word, or several words in backticks (`` `Get notified` ``); backticked text can't contain characters like * _ ~ < > ( ) : ' ".
- **Usage:** `grantrolebtn {Required|button text} {Required|role}`
- **Arguments:**
    - `name` — The text on the button
    - `role` — The role the button gives and takes away
- **Examples:**
    - ``grantrolebtn `Be Cool` @cool`` → a message with a "Be Cool" button; pressing it shows "Given role @cool. Press the button again to undo.", and pressing again shows "Removed role @cool. Press the button again to undo." (from tests/scenarios/buttons-panels.test.ts)
    - a member without Manage Server → "You need permisison to `Manage Server` to use this command" (from tests/scenarios/buttons-panels.test.ts)
- **Common problems:** "I can't give that role: it isn't below my highest role." → move inter·punct's role above it.
- **Audit:** The usage placeholder "ButtonText" isn't a short lowercase noun. The example is a screenshot of the slash form inside `ExampleUserMessageNoPfx`. Not documented: the backtick rule for the text form (argumentparser.ts:466-492), the user's own Manage Roles and hierarchy check (Info.ts:31-47), and that the message has no text. "Edit the text with editmsg" is ambiguous: it edits the message text, not the button label. There's no check on label length (Discord allows 80 characters; unverified what happens past that). The reply reads "permisison" (typo, Info.ts:82).

#### `newpanel` · `/panel new` — `/help/buttons/newpanel`

- **Summary:** Build a message with buttons that give roles or open links.
- **Description (rest):** {Interpunct} posts an editor that only you can use. Set the message text (up to 2000 characters), then add buttons, each with text, an optional emoji, a color, and an action: Nothing, Role or Link. Preview shows the panel to you alone. Save it to the server (needs Manage Server or the bot manager role) or to your own account, with a name of up to 60 characters. Send then turns the editor message into the panel. After saving to the server, Add server command makes a custom command that sends the panel. Role buttons are checked when you send: you need Manage Roles, and your highest role must be above each role.
- **Usage:** `newpanel`
- **Arguments:** none
- **Examples:**
    - `newpanel` → an editor with "Content: 🖉 Edit", "Buttons: 🖉 Edit" and "🖫 Save Panel | 👁 Preview" (from tests/scenarios/buttons-panels.test.ts)
    - after saving → "Your panel has been saved." (from tests/scenarios/buttons-panels.test.ts)
    - someone else presses an editor button → "This is not your panel." (from tests/scenarios/buttons-panels.test.ts)
- **Audit:** "Create a new button panel" doesn't say what a panel is. Nothing explains the editor, saving, the give commands, or the role checks at send time (paneleditor.ts:194-238). The editor has buttons that only answer "TODO": ▸ More (paneleditor.ts:1617), 👁 Preview This and 👁 Preview Saved (paneleditor.ts:1022,1030), plus "TODO more" (paneleditor.ts:893,952). Gated by the fun setting (tictactoe.ts:2681).

#### `editpanel` · `/panel edit` — `/help/buttons/editpanel`

- **Summary:** Open a saved panel in the editor to change it.
- **Description (rest):** Lists the 10 most recently saved panels of this server (only if you have Manage Server or the bot manager role) and 10 of your own. Press one to load it. If you save over an existing name, {Interpunct} asks before overwriting.
- **Usage:** `editpanel`
- **Arguments:** `name` — Not used yet: pick the panel from the list instead
- **Examples:**
    - a member without Manage Server → "+ New", "Server Panels: You do not have permission", "Your Panels:" (from tests/scenarios/buttons-panels.test.ts)
- **Audit:** The `name` argument is ignored. tictactoe.ts:2706 passes `search`, but paneleditor.ts:1862-1870 never uses it, so the documented "{Optional|panel name}" does nothing. The 10-panel limit isn't documented (paneleditor.ts:303-317). The description is lowercase with no period.

#### `sendpanel` · `/panel send` — `/help/buttons/sendpanel`

- **Summary:** Send one of your saved panels in this channel.
- **Description (rest):** Lists saved panels the same way as {Command|editpanel}. Press one, and the list message turns into the panel. Role buttons are checked against you: you need Manage Roles, and your highest role must be above each role.
- **Usage:** `sendpanel`
- **Arguments:** `name` — Not used yet: pick the panel from the list instead
- **Examples:**
    - `sendpanel` → "+ New", "Server Panels: roles", "Your Panels:"; pressing "roles" replaces it with "Pick a role!" and its Get Cool button (from tests/scenarios/buttons-panels.test.ts)
- **Audit:** The name argument is ignored (same as editpanel). The send screen shows a "+ New" button. Nothing says the send replaces the command's reply. Gated by fun (tictactoe.ts:2726).

#### `giverole` · `/give role` — `/help/test/giverole` (suggest `/help/buttons/giverole`)

- **Summary:** Give the panel editor the role it asked for.
- **Description (rest):** Use it only when the editor says "Please type /give role…". The answer goes to your most recent request, and the editor updates.
- **Usage:** `giverole {Required|role}`
- **Arguments:** `role` — The role for the button
- **Examples:**
    - `giverole cool` while the editor is asking → "✓ Set." and the editor shows "Role: @cool" (from tests/scenarios/buttons-panels.test.ts)
    - with no request waiting → "A response is not needed right now. Use this command only if you are prompted." (from tests/scenarios/misc.test.ts, givetext form; same code path RequestManager.ts:45-49)
- **Audit:** The description is "giverole", and the usage "giverole" leaves out its argument. The docs path is under /help/test. The slash group description "only use these when prompted" isn't a summary. The command is gated by fun, so the editor's role step fails while fun is off.

#### `giveemoji` · `/give emoji` — `/help/test/giveemoji` (suggest `/help/buttons/giveemoji`)

- **Summary:** Give the panel editor the emoji it asked for.
- **Description (rest):** Use it only when the editor asks for an emoji. Give an emoji from a server, or its ID. The emoji shows on the button only in the preview and the sent panel.
- **Usage:** `giveemoji {Required|emoji}`
- **Arguments:** `emoji` — A server emoji, or its ID
- **Examples:**
    - `giveemoji nope` → "This command needs an emoji or an emoji id." (from tests/scenarios/misc.test.ts)
    - `giveemoji <:a:12345678901234567>` with no request waiting → "A response is not needed right now. Use this command only if you are prompted." (from tests/scenarios/misc.test.ts)
- **Audit:** The description is "giveemoji", and the usage leaves out its argument. Only custom emoji work: the ID regex at RequestManager.ts:104 rejects Unicode emoji, which isn't documented. Gated by fun.

#### Not documented for users (hidden/debug/removed)

- `givetext` · `/give text` (`/help/test/givetext`): nothing asks for it any more, because the editor uses modals for text (tictactoe.ts:2796-2830). It always answers "A response is not needed right now…". Recommendation: delete the command and `/give text`.

### Hard to document (product issues)

- The panel commands and `giverole`/`giveemoji` have `perms: { fun: true }` (tictactoe.ts:2681,2702,2726; RequestManager.ts:59,79,98). Turning fun off disables an admin feature, and an editor that's already open breaks at the role or emoji step.
- `editpanel`/`sendpanel` take a panel name that does nothing (paneleditor.ts:1862).
- Saved panels can't be deleted (paneleditor.ts has no delete path), and only the 10 most recently saved show (paneleditor.ts:303-317), so older panels become unreachable.
- Role buttons are checked once, by whoever posts them. After that the button works forever, with no list of buttons and no way to revoke one except deleting the message (plans/modernization.md "A list of panels with privileged buttons"; 2.5 re-check pending).
- Two permission models for the same result. `grantrolebtn` needs Manage Server (or the bot manager role) plus Manage Roles and hierarchy. A panel role button needs only Manage Roles and hierarchy at send time, and Manage Server only to save to the server.
- Role and emoji input goes through a separate command typed in the channel. The request lives only in memory (RequestManager.ts:26) and is lost on restart. Answering with the wrong kind ("Expected role.") clears it, so you have to press Edit again.
- Several replies leak internal wording: "not found? name:[…]" (paneleditor.ts:642), "no command name" (:1101), "cannot in pms" (:1113), "you don't have permission" (:1120), 'You need permission to manage the bot to save to this server. ("manage server" permission)' (:579), and the custom command's "tell a server mod to do command /delete or something" (index.ts:325).

## G4 Custom commands & lists

### Pages

#### `/help/customcommands`

- **Title:** Custom commands
- **Summary:** Add your own commands that reply with a text or a random quote.

```dg
{Title|Custom commands}

Custom commands let you add your own text commands, like {Code|rules} or {Code|faq}, that reply with a text you write. Quote lists are custom commands that reply with a random quote from a list on pastebin.com.

{Heading|Set it up}
1. Add a command: {Command|command add rules Be nice. No spam.}
2. Anyone can now use it as a text command with your server's prefix, for example {Code|ip!rules}. Custom commands have no slash form.
3. To change a command, remove it with {Command|command remove} and add it again.

{Heading|Commands}
{CmdSummary|command add}
{CmdSummary|command remove}
{CmdSummary|lists list}
{LinkSummary|/help/customcommands/quotes}

{Heading|Common problems}
- "That command is already built into interpunct bot": pick a name that isn't one of {Interpunct}'s commands.
- "No args.": a custom command replies only when it's used on its own, with nothing after its name.
- Mentions in the text are shown but don't ping anyone.
```

#### `/help/customcommands/quotes`

- **Title:** Quote lists
- **Summary:** Make a command that replies with a random quote from a pastebin list.

```dg
{Title|Quote lists}

A quote list is a custom command that replies with a random quote from a paste on pastebin.com, for example a list of motivational quotes.

{Heading|Set it up}
1. Create a paste on pastebin.com with one quote per paragraph (a blank line between quotes). To credit a quote, end it with " - " and the author: {Code|Mathematics is written for mathematicians. - Nicolaus Copernicus}. Example: {Link|https://pastebin.com/NFuKYjUN|pastebin.com/NFuKYjUN}
2. Add it: {Command|lists add motivation https://pastebin.com/NFuKYjUN}
3. Use it as a text command: {Code|ip!motivation} (with your server's prefix).

{Heading|Using a quote list}
- {Code|motivation} — a random quote
- {Code|motivation 3} — quote number 3
- {Code|motivation halmos} — a random quote containing every word you give
- {Code|motivation single} — treat each line as its own quote, not each paragraph
{Interpunct} shows the quote, its author and its number (like 2/3). Edits to the paste show up the next time the command is used.

{Heading|Commands}
{CmdSummary|lists add}
{CmdSummary|lists edit}
{CmdSummary|lists list}
{CmdSummary|command remove}
```

### Commands

#### `command add` · `/command add` — `/help/customcommands/add`

- **Summary:** Add a custom command that replies with your text.
- **Description (rest):** Anyone can then use it as a text command with the server's prefix; it replies only when used with nothing after its name. Names aren't case sensitive and can't be one of {Interpunct}'s commands. In the text form, put a name with spaces in backticks. Mentions in the text don't ping.
- **Usage:** `command add {Required|name} {Required|text}`
- **Arguments:**
    - `name` — The command's name, typed after the prefix
    - `message` — What the command replies
- **Examples:**
    - `command add rules Be nice. No spam.` → "Command added. Try it with `ip!rules`"; then `ip!rules` → "Be nice. No spam." (from tests/scenarios/custom-commands.test.ts; a recorded example for `command add hello Hello there!` exists in src/docs/examples.ts)
    - `command add test hi` → "That command is already built into interpunct bot. Pick a different name." (same file)
- **Common problems:** "That command already exists" → remove it with {Command|command remove} first; there's no edit.
- **Audit:** Summary "add a custom command" is lower case and says nothing about the result. Doesn't say custom commands are text-only, take no arguments ("No args.", index.ts:310-312), or that mentions don't ping (Info `_tryReply` sends with no allowed mentions, src/Info.ts:422-424).

#### `command remove` · `/command remove` — `/help/customcommands/quotes/remove`

- **Summary:** Remove a custom command or quote list.
- **Description (rest):** Type the name in lower case. You need Manage Server (or the bot manager role).
- **Usage:** `command remove {Required|name}`
- **Arguments:**
    - `name` — The command or list to remove, in lower case
- **Examples:**
    - `command remove faq` → "List faq removed." (from tests/scenarios/custom-commands.test.ts)
- **Audit:** The docs example "Command removed" doesn't match the real reply "List faq removed." Names are stored lower case but removal isn't lowercased (src/commands/quote.ts:343), so `command remove FAQ` says "There is no list named FAQ". Docs path is under /quotes though it removes any custom command. Aliases `lists remove`, `list remove` exist; the `lists add` error suggests `lists delete`, which doesn't exist (messages.ts:552-553).

#### `lists list` · `/command list` — `/help/customcommands/quotes/list`

- **Summary:** Show the server's custom commands and quote lists.
- **Description (rest):** Commands show the start of their text; lists show their pastebin link. Anyone can use it.
- **Usage:** `lists list`
- **Arguments:** none
- **Examples:**
    - `lists list` → "**Lists**:\n> maths: <https://pastebin.com/AbCd1234>" (from tests/scenarios/custom-commands.test.ts)
- **Audit:** The docs example's input is `list lists` (an alias); use `lists list`. Says "quote lists" only, but it shows every custom command (messages.ts:530-541). With none, the reply shows a literal "{Command|lists add}" (messages.ts:543; replies aren't DG-rendered). Slash form is `/command list`, text aliases `list lists`, `command list`; /help/customcommands writes `{Code|/command list}` literally.

#### `lists add` · text only — `/help/customcommands/quotes/add`

- **Summary:** Add a quote list command from a pastebin link.
- **Description (rest):** Separate quotes with a blank line; end a quote with " - " and a name to credit it. The list name can't contain markdown characters. You need Manage Server (or the bot manager role). See {LinkDocs|/help/customcommands/quotes} for how members use the list.
- **Usage:** `lists add {Required|name} {Required|pastebin link}`
- **Arguments:**
    - `name` — The list's command name, one word
    - `pastebin link` — The paste's link, like https://pastebin.com/NFuKYjUN
- **Examples:**
    - `lists add maths https://pastebin.com/AbCd1234` → "Added list maths with pastebin URL <https://pastebin.com/AbCd1234>\nTry it out with `ip!maths`" (from tests/scenarios/custom-commands.test.ts)
    - `lists add other notaurl` → "A valid pastebin URL is required as the second argument to this command. …" (same file)
- **Audit:** Summary "Add custom command list." is vague. Placeholder `{Required|https://pastebin.com/url}`. Unlike `command add`, it doesn't refuse built-in command names (quote.ts:252-300), so such a list never runs. Any text with eight letters/digits in a row passes as a "pastebin URL" (quote.ts:228-234). Error replies link `https://interpunct.info/lists`, which isn't a page (messages.ts). No slash form.

#### `lists edit` · text only — `/help/customcommands/quotes/edit`

- **Summary:** Point an existing quote list at a different pastebin link.
- **Description (rest):** You need Manage Server (or the bot manager role). Edits to the paste itself need no command: {Interpunct} downloads it each time.
- **Usage:** `lists edit {Required|name} {Required|pastebin link}`
- **Arguments:**
    - `name` — The list to change
    - `pastebin link` — The new paste's link
- **Examples:**
    - `lists edit maths https://pastebin.com/ZzZz9999` → "Updated list maths with new pastebin URL <https://pastebin.com/ZzZz9999>\nTry it out with `ip!maths`" (from tests/scenarios/custom-commands.test.ts)
- **Audit:** "Edit custom command list." is vague. It also turns a text custom command into a list, since it only checks the name exists (quote.ts:270). The not-found error suggests `lists add` without the prefix (messages.ts:558).

#### Using a custom command or quote list (no command; on the pages above)

- `(prefix)name` runs it (index.ts:289-357). Text commands: reply with the text; anything after the name → "No args.". Lists: `single` (first word) splits by line, a trailing number picks that quote, other words search (all must match, case-insensitive), no match → "No results for …" in the quote box; reply is an embed with author and "n/total", or plain text without Embed Links (tests "quote lists"). `quickread` deletes the reply after one second (quote.ts:46-48, 140-145): undocumented and odd; leave it out of the docs.
- Panel commands (`sendpanel` type) are created by the panel feature (G3) and show in `lists list`.

#### Not documented for users (hidden/debug/removed)

- `settings lists` (`/help/depricated/settings/lists`): old notice, "depricated". Recommend: hide (G8/G11 owns it).

### Hard to document (product issues)

- Custom commands and lists can only be run as text commands; the slash form can add and list them but not run them (index.ts:283), which will matter if text commands are dropped.
- No edit for text commands (remove and re-add), while lists have `lists edit`; `lists edit` also converts a text command into a list (src/commands/quote.ts:270).
- `command remove` is case sensitive though names are stored lower case (quote.ts:343), and its reply calls every command a "List".
- `lists add` accepts names of built-in commands, which then never run (quote.ts:252-300); `command add` refuses them.
- Pastebin "URL" validation accepts any eight alphanumerics (quote.ts:228); a download failure gives a generic error, not the unused `failed_to_get_list` text (messages.ts:524).
- Error replies link a non-existent page (interpunct.info/lists) and suggest a non-existent `lists delete` (messages.ts:520-588).
- `quickread` deletes the reply after a second (quote.ts:140-145).

## G5 Tickets (B2.4 + G5)

### Pages

#### `/help/ticket`

- **Title:** Tickets
- **Summary:** Let members open a private channel to talk to your staff.

```dg
{Title|Tickets}

Tickets give each member who asks for help their own private channel, which only they and your staff can see. A member reacts to an invitation message, {Interpunct} creates a channel for them in a category you choose, and when you're done, anyone in the ticket can close it with a reaction.

{Heading|What members see}
- They react to the invitation message. {Interpunct} removes their reaction and opens a channel named ticket-(their user ID).
- The ticket starts with a mention of them and your welcome message, with a 🗑️ reaction under it.
- Reacting again while their ticket is open doesn't open a second one: {Interpunct} mentions them in the ticket they already have.
- When someone reacts 🗑️, {Interpunct} renames the channel to closing-…, says who closed it, and deletes the channel after the delete time (1 minute unless you change it).

{Heading|Set it up}
Follow the step-by-step guide: {LinkDocs|/help/ticket/setup}. In short:
1. Create a category that @everyone can't see and {Interpunct} can, and run {Command|ticket category}.
2. Post an invitation message and run {Command|ticket invitation} with its link.
3. Set the welcome message with {Command|ticket welcome}.

{Heading|Commands}
{CmdSummary|ticket category}
{CmdSummary|ticket invitation}
{CmdSummary|ticket welcome}
{CmdSummary|ticket transcripts}
{CmdSummary|ticket ping}
{CmdSummary|ticket autoclose}
{CmdSummary|ticket deletetime}
{CmdSummary|ticket creatorcanclose}
{CmdSummary|ticket dmonclose}
{CmdSummary|ticket diagnose}
{CmdSummary|ticket disable}

{Heading|Common problems}
- Reacting to the invitation does nothing: {Interpunct} couldn't create the channel. Check that it has View Channel and Manage Channels in the ticket category, and that it has every permission the category's overwrites allow (Discord doesn't let a bot copy an overwrite for a permission it doesn't have).
- Your staff can't see new tickets: allow View Channel for the staff role on the category. A ticket copies the category's permissions when it's created, so tickets opened before the change keep the old ones.
- The ticket says "No join message has been set": set one with {Command|ticket welcome}.
- A ticket stays as closing-…: {Interpunct} restarted before deleting it. React 🗑️ again.
- 🗑️ does nothing: it only works in channels of the ticket category whose names start with ticket- or closing-, and only while tickets are set up.
- To turn tickets off, use {Command|ticket disable}.
```

#### `/help/ticket/setup`

- **Title:** Ticket setup
- **Summary:** Set up tickets step by step, from the category to the first test ticket.

```dg
{Title|Ticket setup}

This guide sets up tickets from nothing. You need Manage Server (or the bot manager role) to run the ticket commands.

{Heading|1. Create the ticket category}
Create a category for tickets, for example TICKETS. {Interpunct} creates every ticket channel inside it. Set its permissions in the category's Edit Category → Permissions:
- @everyone: turn off View Channel. Don't turn off Send Messages: members need it in their ticket.
- {Interpunct} (its own role): turn on View Channel and Manage Channels.
- Your staff role, for example {Role|Moderators}: turn on View Channel, so staff see every ticket.
Each ticket copies these permissions when it's created and adds one for the member who opened it. {Interpunct} must itself have every permission these overwrites turn on, or Discord refuses to create the ticket; giving {Interpunct} Administrator avoids this.

{Heading|2. Tell inter·punct about the category}
{ExampleUserMessage|ticket category TICKETS}
Give the category's name (any capitalization) or its ID; with the slash command, pick the category. {Interpunct} checks the permissions from step 1 and tells you what to change if something is wrong.

{Heading|3. Post the invitation message}
Post a message where members can see it, for example in {Channel|support}:
{ExampleUserMessageNoPfx|React 📬 to open a ticket.}
In that channel, {Interpunct} needs View Channel, Read Message History, Add Reactions and Manage Messages (to remove members' reactions).

{Heading|4. Set the invitation}
Right click (or tap and hold) the invitation message, select Copy Message Link, and paste it:
{ExampleUserMessage|ticket invitation https://discord.com/channels/…}
Run this in a channel where {Interpunct} has Manage Channels: it checks that permission in the channel you run the command in.

{Heading|5. Pick the reaction}
React to the invitation message with the emoji you want, for example 📬. Because yours is the first reaction, {Interpunct} adds the same reaction, removes yours and opens a ticket for you: that's your test ticket. Any reaction on the invitation message opens a ticket, so members only need to click the one that's there.

{Heading|6. Set the welcome message}
{ExampleUserMessage|ticket welcome Please describe your request. A moderator will be with you soon.}
{Interpunct} sends it at the top of every new ticket, after a mention of the member who opened it.

Tickets are ready. Close your test ticket by reacting 🗑️ on its first message.

{Heading|Optional settings}
- Keep a copy of every message sent in tickets: {Command|ticket transcripts}
- Mention your staff when the member writes their first message: {Command|ticket ping}
- Close tickets the member never wrote in: {Command|ticket autoclose}
- Change how long a closed ticket stays before it's deleted (1 minute by default): {Command|ticket deletetime}
- Stop members from closing their own ticket once they've written in it: {Command|ticket creatorcanclose}
- Stop DMing members when their ticket is closed (on by default): {Command|ticket dmonclose}

{Heading|Check your setup}
{Command|ticket diagnose} tells you the next step that's missing.

{Heading|Multiple ticket types}
Not yet. If you want this, ask in the {Link|https://interpunct.info/support|support server}.
```

### Commands

#### `ticket category` · `/ticket category` — `/help/ticket/category`

- **Summary:** Set the category that new tickets are created in.
- **Description (rest):** {Interpunct} checks the category's permissions before saving: @everyone must have an overwrite that doesn't allow View Channel and doesn't deny Send Messages, and {Interpunct} needs View Channel and Manage Channels there. See {LinkDocs|/help/ticket/setup} for the permissions to set. The category doesn't have to be empty.
- **Usage:** `ticket category {Required|category}`
- **Arguments:**
    - `category` — The category for ticket channels (in the text form, its name or ID)
- **Examples:**
    - `ticket category TICKETS` → "Success! Tickets will be created in the #TICKETS channel." followed by the next setup step (from tests/scenarios/tickets.test.ts "walks through setup")
    - `ticket category NOPE` → "I could not find a category with that name. Make sure you have made a category and its permissions look like this: https://i.imgur.com/IgmAku7.png" (from tests/scenarios/tickets.test.ts "rejects missing / misconfigured categories")
- **Common problems:** "@everyone must not be allowed to Read Text Channels…" → turn off View Channel for @everyone on the category. "Make sure your permissions for #… are set up like this" → the category has no @everyone overwrite at all; add one with View Channel off. "I need permission to View Channels / MANAGE CHANNELS" → add an overwrite for {Interpunct}'s role on the category.
- **Audit:** Summary "Active tickets will be put into the category you set." is passive and the second sentence ("It must be empty") is false: the emptiness check is commented out (src/commands/ticket.ts:532-542). Usage `{Required|CATEGORY NAME}` is shouting; the name is matched case-insensitively or by ID (ticket.ts:484-490); `<#id>` mentions don't match in the text form. Slash option "Category to use tickets in" accepts any channel type; a non-category gives the "could not find a category with that name" error. The error replies point at imgur screenshots and use old permission names ("Read Text Channels & See Voice Channels", "MANAGE CHANNELS") (ticket.ts:493-529). The check doesn't cover the Discord rule that the bot must hold every permission it copies into the ticket's overwrites.

#### `ticket invitation` · `/ticket invitation` — `/help/ticket/invitation`

- **Summary:** Set the message that members react to to open a ticket.
- **Description (rest):** Any reaction on the invitation message opens a ticket for the member who reacted; {Interpunct} removes their reaction. If nobody has reacted yet, the first reaction is copied by {Interpunct} so members have one to click. In the invitation's channel {Interpunct} needs Read Message History, Add Reactions and Manage Messages; it also checks Manage Channels in the channel you run the command in.
- **Usage:** `ticket invitation {Required|message link}`
- **Arguments:**
    - `message_link` — The invitation message's link (right click it and select Copy Message Link)
- **Examples:**
    - `ticket invitation https://discord.com/channels/…` → "The ticket invitation message is set! React to the invitation message to pick the reaction." followed by the next setup step (from tests/scenarios/tickets.test.ts "walks through setup")
    - `ticket invitation not a link` → "Right click/tap and hold the message you want to use as an invitation message and select Copy Message Link. Then use it {Command|ticket invitation PASTE}" (from tests/scenarios/tickets.test.ts "rejects bad links")
- **Common problems:** "I could not find the message you linked…" → {Interpunct} needs View Channel and Read Message History in that channel. "In order for me to remove reactions…" → give it Manage Messages there.
- **Audit:** Doesn't say that any emoji works, that the first reaction is mirrored, or that the admin's own first reaction opens a ticket for them (ticket.ts:1150-1166). Manage Channels is checked in the command's channel (`info.myChannelPerms`, ticket.ts:678), not the category: known bug 4 in plans/cleanup.md. Per plans/modernization.md "Buttons over reactions", the invitation becomes a "Create ticket" button (reusing `CREATETICKET`); old invitations keep their reaction handler, so the reaction docs stay for existing servers.

#### `ticket welcome` · `/ticket welcome` — `/help/ticket/welcome`

- **Summary:** Set the message sent at the top of every new ticket.
- **Description (rest):** {Interpunct} sends a mention of the member who opened the ticket, then this message. If transcripts are on, it adds that messages in the ticket are logged. Leave the message empty to remove it; tickets then say no welcome message has been set. Roles in the message are pinged only if they're mentionable or you have Mention Everyone; @everyone and @here need Mention Everyone.
- **Usage:** `ticket welcome {Optional|message}`
- **Arguments:**
    - `message` — What to say in new tickets (leave empty to remove it)
- **Examples:**
    - `ticket welcome Please describe your request.` → "Success! Ticket welcome message set." followed by the next setup step (from tests/scenarios/tickets.test.ts)
    - `ticket welcome` → "Success! Ticket welcome message removed." (from tests/scenarios/tickets.test.ts "other config commands")
- **Audit:** The slash option says "(Mention and Name in curly brackets work)", which is false: the welcome is sent as is (ticket.ts:887-893); `{Mention}`/`{Name}` only apply to the double-join and self-assign messages (ticket.ts:837-849), which no command sets. Usage marks the message `{Required|…}` though empty is allowed. The mention rules (ticket.ts:144-190, tests "ticket ping / welcome: @everyone…") aren't documented.

#### `ticket transcripts` · `/ticket logs_transcripts` — `/help/ticket/transcripts`

- **Summary:** Copy every message sent in tickets into a channel.
- **Description (rest):** Each message is copied as "@member's ticket: [@author]: message", with its first embed and its attachments re-uploaded. Edits and deletions aren't copied. Members see a note in new tickets that their messages are logged. {Interpunct} needs View Channel and Send Messages in the transcripts channel. There's no way to turn transcripts off except {Command|ticket disable}.
- **Usage:** `ticket transcripts {Required|channel}`
- **Arguments:**
    - `log_channel` — The channel to copy ticket messages into
- **Examples:**
    - `ticket transcripts #transcripts` → "Success! Messages people send in tickets will be copied into #transcripts" (from tests/scenarios/tickets.test.ts "other config commands")
- **Audit:** Usage uses `{Channel|ticket-transcripts}` instead of a placeholder, so the next-step suggestion renders as a literal command (`/ticket logs_transcripts log_channel:#ticket-transcripts`, tests "/ticket subcommands"). Slash name `logs_transcripts` and option `log_channel` are leftovers of the removed logs feature; the text name is `transcripts`. Copies come from every channel in the category, not only ticket- channels (ticket.ts:1047). Transcripts only run when an invitation is set (ticket.ts:1044); tickets opened by the `CREATETICKET` button on a server without an invitation aren't transcribed. No unset.

#### `ticket ping` · `/ticket ping` — `/help/ticket/ping`

- **Summary:** Mention your staff when a member writes their first message in their ticket.
- **Description (rest):** Sent once per ticket, when the member who opened it first writes there (staff messages don't trigger it). The text can be any message with mentions. Roles are pinged only if they're mentionable or you have Mention Everyone; @everyone and @here need Mention Everyone. Leave it empty to turn the ping off (text form only).
- **Usage:** `ticket ping {Optional|message}`
- **Arguments:**
    - `who` — Who to mention, like @Moderators, with any text you want
- **Examples:**
    - `ticket ping @Moderators new ticket` → "Success! Ticket ping set." (from tests/scenarios/tickets.test.ts "other config commands")
    - `ticket ping` → "Success! Ticket ping removed." (same test)
- **Audit:** "do {Command|ticket ping} to unset" in the summary; the slash option is required, so the slash form can't unset it (src/SlashCommandManager.ts:1207-1212). "after someone says something" is wrong: only the creator's first message triggers it (ticket.ts:1104). Placeholder `{Required|@Who to ping}` breaks the style guide.

#### `ticket autoclose` · `/ticket autoclose` — `/help/ticket/autoclose`

- **Summary:** Close new tickets that the member who opened them never writes in.
- **Description (rest):** A ticket where its member has sent a message is never closed automatically; staff messages don't count. {Interpunct} posts "(time) inactivity" and closes the ticket as if its member closed it. The setting applies to tickets opened after you change it. Set the time to 0s to turn it off. The timer is lost if {Interpunct} restarts.
- **Usage:** `ticket autoclose {Required|time}`
- **Arguments:**
    - `time` — How long a ticket can stay without a message from its member, like 15m (0s turns it off)
- **Examples:**
    - `ticket autoclose 15min` → "Success! Tickets will be automatically closed if no one has said anything after the time period." (from tests/scenarios/tickets.test.ts)
    - `ticket autoclose 0s` → "Success! Ticket autoclose removed." (same test)
- **Audit:** Summary has markup, a typo ("sent anything it") and the off value. "if no one has sent anything" is wrong: only the creator's message stops it (ticket.ts:906, 1104). The close message says "Ticket closed by @member for inactivity" and the DM says the member closed it (ticket.ts:908; test "autoclose: closes a ticket nobody wrote in"). Timers are in memory (ticket.ts:911-916): known bug 6. Slash option text is the "before" example in plans/docs-style.md.

#### `ticket deletetime` · `/ticket deletetime` — `/help/ticket/deletetime`

- **Summary:** Set how long a closed ticket stays before its channel is deleted.
- **Description (rest):** The default is 1 minute; 0s sets it back to the default. Messages sent in this time are still copied to transcripts. If {Interpunct} restarts before the channel is deleted, react 🗑️ again.
- **Usage:** `ticket deletetime {Required|time}`
- **Arguments:**
    - `time` — How long to wait after closing, like 1m (0s sets the default, 1 minute)
- **Examples:**
    - `ticket deletetime 2min` → "Success! Tickets will deleted in 2 minutes after closing." (from tests/scenarios/tickets.test.ts)
    - `ticket deletetime 0s` → "Success! Ticket delete time set to default (1min)." (same test)
- **Audit:** Summary lower case, run-on, mentions defaults in the summary. Slash option "How long from trash can to gone ticket" is jargon. Reply has a typo ("will deleted"). Delete timer is in memory (ticket.ts:796): known bug 6.

#### `ticket creatorcanclose` · `/ticket creatorcanclose` — `/help/ticket/creatorcanclose`

- **Summary:** Choose whether members can close their own ticket after writing in it.
- **Description (rest):** On (yes) by default. With no, a member can still close their ticket before writing in it, and members with Manage Channels can always close it. Anyone else who can see the ticket can close it with 🗑️ either way.
- **Usage:** `ticket creatorcanclose {Required|yes or no}`
- **Arguments:**
    - `can` — Yes lets members close their own ticket at any time
- **Examples:**
    - `ticket creatorcanclose no` → "Success! The author of the ticket can only close it before they've sent any messages." (from tests/scenarios/tickets.test.ts)
    - `ticket creatorcanclose yes` → "Success! The author of the ticket can close it themselves" (same test)
- **Audit:** Description "themself" and trailing space; doesn't say the default (yes), the "before they've written" nuance (ticket.ts:732-746), or the Manage Channels bypass. Slash option "Can close?" says nothing.

#### `ticket dmonclose` · `/ticket dmonclose` — `/help/ticket/dmonclose`

- **Summary:** Choose whether members get a DM when their ticket is closed.
- **Description (rest):** On by default. The DM says who closed the ticket and links the invitation's channel. Members who don't accept DMs from the server don't get it.
- **Usage:** `ticket dmonclose {Required|yes or no}`
- **Arguments:**
    - `dm` — Yes sends the member a DM when their ticket is closed
- **Examples:**
    - `ticket dmonclose yes` → "Success! The author of the ticket will be DMed when the ticket is closed." (from tests/scenarios/tickets.test.ts); the member then gets "Your ticket in #rank-requests was closed by @owner." (test "dmonclose yes")
- **Audit:** Doesn't say it's on by default (src/Database.ts:461; test "walks through setup" notes it). "dm'd" spelling.

#### `ticket diagnose` · `/ticket diagnose` — `/help/ticket/diagnose`

- **Summary:** Show the next missing step of your ticket setup.
- **Description (rest):** It doesn't check permissions yet; for permission problems see {LinkDocs|/help/ticket}.
- **Usage:** `ticket diagnose`
- **Arguments:** none
- **Examples:**
    - `ticket diagnose` → "TODO Ticketing is all set up! For more settings, check the docs: …" (from tests/scenarios/tickets.test.ts "walks through setup")
- **Audit:** "Use this command if tickets aren't working" promises a diagnosis it doesn't do: it prints "TODO" plus the same next-step suggestions every setting command already shows (ticket.ts:601-607). Either implement the checks (category/invitation permissions) or rename the summary as above and drop "TODO" from the reply.

#### `ticket disable` · `/ticket disable` — `/help/ticket/disable`

- **Summary:** Turn tickets off and remove all ticket settings.
- **Description (rest):** {Interpunct} asks you to confirm with a button. Every ticket setting is removed, so you start again from {Command|ticket category} to turn tickets back on. Open ticket channels stay, but 🗑️ no longer closes them: delete them yourself.
- **Usage:** `ticket disable`
- **Arguments:** none
- **Examples:**
    - `ticket disable` → "Are you sure you want to disable tickets?" with Disable Tickets / Cancel buttons; after Disable Tickets: "Success! Tickets have been disabled." (from tests/scenarios/tickets.test.ts "ticket disable")
- **Audit:** "Disable tickets." doesn't say all settings are wiped (ticket.ts:240) or what happens to open tickets. /help/ticket says "To disable tickets, delete the invitation message and the ticket category", which is outdated. The confirm buttons accept a click from anyone: known bug 2.

#### `createticketbtn` · text only — `/help/test/createticketbtn`

- **Summary:** Post a button that members click to open a ticket.
- **Description (rest):** The button works like reacting to the invitation message and answers the member privately with a link to their ticket. It needs the ticket category ({Command|ticket category}); 🗑️, transcripts and the staff ping also need an invitation message to be set. The button text is one word.
- **Usage:** `createticketbtn {Required|button text}`
- **Arguments:**
    - `button text` — The button's label, one word
- **Examples:**
    - `createticketbtn Ticket` → a message with a "Ticket" button; clicking it replies privately "Your ticket: #ticket-…" (from tests/scenarios/tickets.test.ts "the createticketbtn button opens a ticket")
    - clicking it before setup → "Tickets are not set up on this server. An admin can set them up with `ticket category`; see <https://interpunct.info/help/ticket/setup>." (same file)
- **Audit:** Docs path is `/help/test/…` and the description is "createticketbtn `Ticket message`", so it's invisible as a ticket feature. A multi-word backticked label at the end gets a usage error (backtick parser, src/commands/argumentparser.ts:474; test comment); only one-word labels work. The posted message's text is a zero-width space (src/commands/fun/buttongames/tictactoe.ts:1230). No slash form. The plan ("Buttons over reactions") makes this the invitation; until then, recommend moving it to `/help/ticket/createticketbtn` and listing it on /help/ticket only once the header buttons exist.

#### Reaction and button controls (no command; document on /help/ticket)

- 📬 (any emoji) on the invitation: opens a ticket, or mentions the member in their open one ("Your ticket is here."). (ticket.ts:1150-1166, 869-878)
- 🗑️ on any message in a ticket channel: closes it. Anyone who can see the ticket can do it; the creator can't after writing if creatorcanclose is no. (ticket.ts:1140-1146)
- 📝 on the header: posts "This ticket has been assigned to @helper." Only shown when `enable_assignment` is set, which no command sets (test "📝 self-assign … seeded in the database"). Don't document until a command exists.
- `CREATETICKET` button: see createticketbtn.
- Audit: none of this is documented except "Reaction controls" in the feature list. All of it moves to Create/Close/Claim buttons in G5 (plans/modernization.md); "Tickets on private threads" would later replace categories, channel names and delete timers, so the setup guide's category steps are temporary.

#### Not documented for users (hidden/debug/removed)

- `ticket info` (`/help/ticket/info`, text only): prints the raw ticket settings as JSON; description "debug command". Recommend: hide from docs and the /help/ticket list (it isn't listed today).
- `ticket logs` (`/help/ticket/logs`, text only): replies that logs are discontinued and points at transcripts; perms {} so anyone gets the notice. Recommend: keep the stub, hide from lists.
- `/ticket setup` (slash only, routes to `help ticket setup`): shows the setup guide; text `ticket setup` reaches the same page through the docs-page fallback (index.ts:358-375). Recommend: summary "Show the step-by-step guide to setting up tickets."; no own docs page.

### Hard to document (product issues)

- Any reaction on the invitation opens a ticket, and the admin's own first reaction opens a ticket for them (src/commands/ticket.ts:1150-1166). Members can't tell which emoji matters, and the guide has to warn admins.
- Ticket creation failures are silent: a missing Manage Channels in the category, or a category overwrite the bot can't copy, throws inside the reaction handler and the member sees nothing (ticket.ts:880-886, index.ts reaction handler `perr`).
- Anyone who can see a ticket can close it with 🗑️; there's no staff-only option (ticket.ts:1140-1146). creatorcanclose only restricts the creator.
- Text and slash differ: slash `ticket ping` can't unset (required option, src/SlashCommandManager.ts:1207), slash `transcripts` is named `logs_transcripts`/`log_channel`, `ticket info` has no slash form, `/ticket setup` has no text command.
- No way to turn transcripts off or change the ticket channel name; no way to set the double-join/self-assign texts or turn on self-assign (`enable_assignment`), though the code supports them (ticket.ts:832-849, 1131).
- Tickets opened by the button on a server with no invitation set can't be closed with 🗑️ and get no transcripts or ping, because those handlers require an invitation (ticket.ts:1044, 1126).
- `ticket disable` wipes all settings and orphans open tickets (ticket.ts:240).
- Autoclose and delete timers are in memory and lost on restart (ticket.ts:796, 911): known bug 6.
- Autoclose and its DM attribute the close to the ticket's member ("Ticket closed by @member for inactivity", ticket.ts:908).
- `ticket category` error replies link imgur screenshots that docs can't keep in sync; permission names are old ("Read Text Channels", "MANAGE CHANNELS").
- `ticket diagnose` replies "TODO …" (ticket.ts:606).

## G6 Quickrank

### Pages

#### `/help/quickrank`

- **Title:** Quickrank
- **Summary:** Let moderators give ranks with one command or a reaction.

```dg
{Title|Quickrank}

Quickrank lets your moderators give members one or more roles quickly: by name with {Command|rank}, or by reacting to the member's message with a rank emoji. A role can also give other roles with it, so ranking someone SUB-10 can give SUB-15 and SUB-20 as well.

{Heading|What it looks like}
{ExampleUserMessage|rank {Atmention|member} sub-10}
{ExampleBotMessage|{Atmention|member}, You were given the roles {Role|SUB-10}, {Role|SUB-15}, and {Role|SUB-20} by {Atmention|moderator}}
Or react to the member's message with the rank's emoji, then click the ✅ that {Interpunct} adds within a minute.

{Heading|Who can rank}
Members with Manage Roles, for roles below their highest role, and members with the quickrank role ({Command|quickrank set role}), for any quickrank role. {Interpunct} needs Manage Roles, and its highest role must be above the roles it gives.

{Heading|Set it up}
Follow {LinkDocs|/help/quickrank/setup}.

{Heading|Commands}
{CmdSummary|rank}
{CmdSummary|quickrank list}
{CmdSummary|quickrank add named}
{CmdSummary|quickrank add reaction}
{CmdSummary|quickrank add time}
{CmdSummary|quickrank add provides}
{CmdSummary|quickrank remove role}
{CmdSummary|quickrank set role}

{Heading|Common problems}
- Reacting does nothing: rank emojis must be custom emojis from this server, and you need Manage Roles or the quickrank role.
- "I can't give that role": move {Interpunct}'s role above the rank roles in Server Settings → Roles.
- {Command|rank} says it couldn't find the member: mention them, and make sure they've been active recently.
- More errors: {LinkDocs|/errors/quickrank}
```

#### `/help/quickrank/setup`

- **Title:** Quickrank setup
- **Summary:** Set up rank names, emojis and role chains step by step.

```dg
{Title|Quickrank setup}

This example sets up three speedrun ranks, {Role|SUB-10}, {Role|SUB-15} and {Role|SUB-20}, where SUB-10 also gives the other two. You need Manage Server (or the bot manager role) for the setup commands, and Manage Roles with your highest role above each rank role.

{Heading|1. Check inter·punct's role}
In Server Settings → Roles, give {Interpunct} Manage Roles and drag its role above the rank roles.

{Heading|2. Give each rank a name}
{ExampleUserMessage|quickrank add named sub-10 {Role|SUB-10}}
{ExampleUserMessage|quickrank add named sub-15 {Role|SUB-15}}
{ExampleUserMessage|quickrank add named sub-20 {Role|SUB-20}}
In the text command, put a name with spaces in backticks, like {Code|`gold pot`}. Names can't contain commas.

{Heading|3. Give ranks an emoji (optional)}
{ExampleUserMessage|quickrank add reaction {Emoji|sub10} {Role|SUB-10}}
Use custom emojis from this server. Moderators then react with the emoji on a member's message and click ✅ to give the rank.

{Heading|4. Rank by time (optional)}
{ExampleUserMessage|quickrank add time <10m {Role|SUB-10}}
{ExampleUserMessage|quickrank add time <15m {Role|SUB-15}}
Then {Command|rank @member sub-12} gives every time rank of 12 minutes or more, here SUB-15.

{Heading|5. Chain ranks with provides}
{ExampleUserMessage|quickrank add provides {Role|SUB-10} -> {Role|SUB-15}}
{ExampleUserMessage|quickrank add provides {Role|SUB-15} -> {Role|SUB-20}}
Now ranking someone SUB-10 also gives SUB-15 and SUB-20, and SUB-15 also gives SUB-20.

{Heading|6. Let a role rank without Manage Roles (optional)}
{ExampleUserMessage|quickrank set role {Role|Verifiers}}
Members with that role can give every quickrank role, so don't add admin roles to quickrank.

{Heading|7. Check it}
{ExampleUserMessage|quickrank list}
To undo a mistake, {Command|quickrank remove role} removes a role's names, emoji, times and provides.
```

#### `/errors/quickrank`

- **Title:** Quickrank errors
- **Summary:** Errors from rank and the quickrank commands, and how to fix them.

```dg
{Title|Quickrank errors}
{LinkSummary|/errors/quickrank/invalid-role}
{LinkSummary|/errors/quickrank/invalid-member}
{LinkSummary|/errors/quickrank/invalid-sub-time}
{LinkSummary|/errors/quickrank/deleted-role}
{LinkSummary|/errors/quickrank/name/comma-not-allowed}
{LinkSummary|/errors/quickrank/name-already-used}
{LinkSummary|/errors/quickrank/emoji-already-used}
```

#### Error pages (overview = the reply; detail = website only; mainPath stays `/help/quickrank`)

- `/errors/quickrank/invalid-role` — overview: "I don't know that rank. See the rank names with {Command|quickrank list}." detail: "Rank names are set with {Command|quickrank add named}; separate several names with commas."
- `/errors/quickrank/invalid-member` — keep overview "I could not find that member on this server."; detail: "Mention the member (or use their ID) as the first argument of {Command|rank}. If they haven't been active since I last restarted, I may not find them yet."
- `/errors/quickrank/invalid-sub-time` — overview: "I need a number of minutes after sub, like sub-10."; detail "".
- `/errors/quickrank/deleted-role` — overview: "One of the roles that rank gives was deleted. Remove it with {Command|quickrank remove role} and add the new role again."
- `/errors/quickrank/name/comma-not-allowed` — overview: "Rank names can't contain commas: {Command|rank} uses commas to separate names."
- `/errors/quickrank/name-already-used` — keep (already a good reply).
- `/errors/quickrank/emoji-already-used` — keep.

### Commands

#### `rank` · `/rank` — `/help/quickrank/rank`

- **Summary:** Give a member one or more quickrank roles by name.
- **Description (rest):** Each name gives its role plus every role it provides. sub-N (or subN) gives every time rank of N minutes or more. Roles the member already has are skipped. You need Manage Roles with your highest role above each role given, or the quickrank role; {Interpunct} needs Manage Roles and a role above them.
- **Usage:** `rank {Required|member} {Required|ranks}`
- **Arguments:**
    - `who` — The member to rank
    - `ranks` — Rank names, separated by commas, like sub-10, gold pot
- **Examples:**
    - `rank @member gold pot` → "@member, You were given the role @SUB-10 by @owner" (from tests/scenarios/quickrank.test.ts "rank by name")
    - `rank @member sub-10` with provides → "@member, You were given the roles @SUB-10, @SUB-15, and @SUB-20 by @owner" (from tests/scenarios/quickrank.test.ts "rank follows provides chains")
    - member already has it → "@owner, No roles were given. member already has @SUB-10" (from tests/scenarios/quickrank.test.ts)
- **Common problems:** "I could not find that member" → the member isn't in {Interpunct}'s cache (known bug 12); mention them after they've sent a message. A usage error after a sub-N → no time rank matches N.
- **Audit:** Summary lower case, mentions configuration instead of the result; placeholder `{Required|comma, separated, list, of, role, names}`. Who can use it isn't stated (perms {} with checks in body, src/commands/role.ts:613-616, 655-658). Members are looked up in the cache only (role.ts:581): known bug 12. sub-N with only `>` rules or no matching rule gives the generic usage error (role.ts:624-626), not a "no rank" message. Text reply has a doubled mention ("@owner, @member, …").

#### `quickrank list` · `/quickrank list` — `/help/quickrank/list`

- **Summary:** Show every quickrank role and how to give it.
- **Description (rest):** You need Manage Server, the bot manager role, or the quickrank role.
- **Usage:** `quickrank list`
- **Arguments:** none
- **Examples:**
    - `quickrank list` → "Users with permission to manage roles are allowed to use quickrank\n- @SUB-10: react with :sub10:✅ or use the command `rank @user sub-10`. This role also gives @SUB-15 when given with quickrank.\n- @SUB-15: use the command `rank @user sub-15`." (from tests/scenarios/quickrank.test.ts "quickrank list")
    - before setup → "Quickrank has not been set up yet on this server." (same test)
- **Audit:** Who can use it isn't documented (role.ts:446-451). The output shows a `>` time rule as "sub-N" and only the last name and time per role (role.ts:470-477, 508-514), so the list can be wrong or incomplete.

#### `quickrank add named` · `/quickrank add named` — `/help/quickrank/name`

- **Summary:** Give a role a name to use with the rank command.
- **Description (rest):** Names aren't case sensitive and can't contain commas; each name gives one role. In the text form, put a name with spaces in backticks. You need Manage Server (or the bot manager role) and Manage Roles with your highest role above the role.
- **Usage:** `quickrank add named {Required|name} {Required|role}`
- **Arguments:**
    - `name` — The name to type after rank, like sub-10 (no commas)
    - `role` — The role the name gives
- **Examples:**
    - ``quickrank add named `sub-10` @SUB-10`` → "Done!" (from tests/scenarios/quickrank.test.ts "add named")
- **Audit:** Usage `{Required|backtick surrounded name}`: backticks are only needed for spaces (single words work, argumentparser.ts:475-481). The extra Manage Roles check (role.ts:178-179) isn't documented. Reply "Done!" doesn't say what was added.

#### `quickrank add reaction` · `/quickrank add reaction` — `/help/quickrank/reaction`

- **Summary:** Give a role an emoji that moderators react with to rank someone.
- **Description (rest):** Use a custom emoji from this server. To rank, react with the emoji on the member's message, then click the ✅ {Interpunct} adds within a minute. You need Manage Server (or the bot manager role) and Manage Roles with your highest role above the role.
- **Usage:** `quickrank add reaction {Required|emoji} {Required|role}`
- **Arguments:**
    - `reaction` — A custom emoji from this server
    - `role` — The role the emoji gives
- **Examples:**
    - `quickrank add reaction :sub10: @SUB-10` → "Done!" (from tests/scenarios/quickrank.test.ts "reaction ranking")
- **Audit:** "react to messages and click check with" is garbled; doesn't say custom emoji only (argumentparser.ts:239; index.ts:1098 ignores Unicode emoji).

#### `quickrank add time` · text only — `/help/quickrank/time`

- **Summary:** Give a role a time limit so rank sub-N gives it.
- **Description (rest):** With <10m, {Command|rank @member sub-N} gives the role when N is 10 or less. Only < works; a > rule is saved but never used. You need Manage Server (or the bot manager role) and Manage Roles with your highest role above the role.
- **Usage:** `quickrank add time {Required|<time} {Required|role}`
- **Arguments:**
    - `time` — < and a time with no space, like <10m
    - `role` — The role to give
- **Examples:**
    - `quickrank add time <10m @SUB-10` → "Done!" (from tests/scenarios/quickrank.test.ts "rank by time")
- **Audit:** "unsed" typo; not listed on /help/quickrank; no slash form. `>` is stored but ignored (role.ts:620): known bug 11; document only < until fixed.

#### `quickrank add provides` · `/quickrank add provides` — `/help/quickrank/provides`

- **Summary:** Make one quickrank role also give another role.
- **Description (rest):** Chains work: if SUB-10 gives SUB-15 and SUB-15 gives SUB-20, ranking SUB-10 gives all three. This also applies to reaction ranking. You need Manage Server (or the bot manager role) and Manage Roles with your highest role above the second role.
- **Usage:** `quickrank add provides {Required|role} -> {Required|role given with it}`
- **Arguments:**
    - `role1` — The role that gives another one
    - `role2` — The role given along with the first
- **Examples:**
    - `quickrank add provides @SUB-10 -> @SUB-15` → "done" (from tests/scenarios/quickrank.test.ts)
    - the same again → "already provides :x: bad." (from tests/scenarios/quickrank.test.ts "duplicate names")
- **Audit:** Placeholders `@role 1`/`@role 2`. The duplicate error is unfriendly. Wrong example on /help/quickrank/setup (`SUB-20 -> SUB-20`; should be SUB-15 -> SUB-20). No way to remove one link (only `quickrank remove role` on the first role).

#### `quickrank remove role` · `/quickrank remove` — `/help/quickrank/remove/role`

- **Summary:** Remove a role's names, emoji, times and provides from quickrank.
- **Description (rest):** Other roles that provide this role keep doing so; remove those with {Command|quickrank remove role} on them. You need Manage Server (or the bot manager role).
- **Usage:** `quickrank remove role {Required|role}`
- **Arguments:**
    - `role` — The role to remove from quickrank
- **Examples:**
    - `quickrank remove role @SUB-10` → "ok. (gone @SUB-10) (removed 2 roles.)" (from tests/scenarios/quickrank.test.ts)
    - again → "not ok:( not gone @SUB-10 ):" (same test)
- **Audit:** "entirely" is wrong: provides entries pointing _to_ the role stay (role.ts:345-350 only deletes the role's own key). Replies are jokey and "removed 2 roles" counts settings, not roles. Slash path is `/quickrank remove`, text `quickrank remove role`.

#### `quickrank set role` · `/quickrank set role` — `/help/quickrank/role`

- **Summary:** Let members with a role give quickrank roles without Manage Roles.
- **Description (rest):** Members with this role can give every quickrank role to anyone, so don't add admin roles to quickrank. You need Manage Server (or the bot manager role) and must be able to manage every role quickrank gives. There's one quickrank role; setting another replaces it, and it can't be removed.
- **Usage:** `quickrank set role {Required|role}`
- **Arguments:**
    - `role` — Members with this role can rank without Manage Roles
- **Examples:**
    - `quickrank set role @verifiers` → "Quickrank role set to @verifiers! Members with the @verifiers role can give any user these roles with quickrank: @SUB-10" (from tests/scenarios/quickrank.test.ts)
- **Audit:** Description is four sentences in one; slash option "Role of people who can bypass quickrank" is backwards (they bypass Manage Roles, not quickrank). No unset (role.ts:269). The "manage every configured role" check (role.ts:281-284) isn't documented.

#### Reaction ranking (no command; on /help/quickrank)

- React with a rank emoji on a member's message (you need Manage Roles or the quickrank role); {Interpunct} adds ✅; add more rank emojis if you like, then click ✅ within a minute. If you don't, {Interpunct} removes its ✅. The roles go to the message's author; on {Interpunct}'s own messages in a ticket channel, to the ticket's member (index.ts:1196-1227). Errors are posted in the channel: ":x: Role not found.", ":x: You do not have permission to manage @X.", ":x: I do not have permission to manage @X." (index.ts:1236-1271).
- Audit: the ticket-header case isn't documented anywhere. Per "Buttons over reactions" this keeps reactions, with a quickrank button added to the ticket header later. Errors differ from the command's (no docs links).

#### Not documented for users (hidden/debug/removed)

- none.

### Hard to document (product issues)

- `quickrank add time >` is stored but never used (src/commands/role.ts:620): known bug 11.
- `rank` only finds cached members (role.ts:581): known bug 12; "I could not find that member" for a member who is on the server.
- No way to remove one name, emoji, time or provides link, or to unset the quickrank role; `quickrank remove role` removes everything for a role and leaves provides that point to it (role.ts:321-350).
- `quickrank list` shows only one name and one time per role and shows `>` rules as sub-N (role.ts:470-514).
- `quickrank add time` has no slash form; `/quickrank remove` vs text `quickrank remove role`.
- Reaction ranking checks the ranker's role position only for roles not already held and doesn't check that {Interpunct} has Manage Roles before trying (index.ts:1243-1271), and fails silently for Unicode emoji (index.ts:1098); a role give that Discord refuses gives no reply.
- Reaction ranking on a bot message in a ticket channel takes the first number in the channel topic as the member (index.ts:1205-1212): undocumented and fragile.
- Reply texts are jokey or terse ("Done!", "done", "already provides :x: bad.", "not ok:( not gone … ):").

## G7 settings, welcome, autoban

### Pages

**`/help/configuration`** — rewrite.

- Title: Configuration
- Summary: Set the prefix, who manages the bot, and who sees error messages

```dg
{Title|Configuration}
These settings change how {Interpunct} works on your whole server. Changing them needs Manage Server or the bot manager role.

{Heading|Set it up}
1. To let a role besides admins change {Interpunct}'s settings, use {Command|set managebotrole}.
2. If your members use text commands, pick a prefix with {Command|set prefix}. The default is {Code|ip!}, and mentioning {Interpunct} always works too.
3. Choose who sees error messages from text commands with {Command|set showerrors}, and who is told about commands that don't exist with {Command|set showunknowncommand}.
4. Fun commands and games are on by default. Turn them off with {Command|fun}.

{Heading|Commands}
{CmdSummary|set prefix}
{CmdSummary|set managebotrole}
{CmdSummary|set showerrors}
{CmdSummary|set showunknowncommand}
{CmdSummary|fun}

{Heading|Common problems}
- You forgot the prefix: mention {Interpunct} instead, like {Code|@inter·punct set prefix ip!}.
- A text command does nothing: error messages may be hidden. Turn them back on with {Command|set showerrors} set to always.
- Slash commands always show their errors to the person who used them, whatever these settings say.
```

**`/help/messages`** — rewrite.

- Title: Welcome and goodbye messages
- Summary: Post a message when someone joins or leaves the server

```dg
{Title|Welcome and goodbye messages}
{Interpunct} can post a message in a channel when someone joins your server, and another when someone leaves (or is kicked or banned).

{Heading|Set it up}
1. Make sure {Interpunct} can send messages in the channel, for example {Channel|welcome}.
2. Set the welcome message with {Command|messages set welcome}. Put {Code|\{Mention\}} where the new member should be mentioned and {Code|\{Name\}} where their name should go.
3. Set the goodbye message with {Command|messages set goodbye}.
4. To stop either one, use {Command|messages remove welcome} or {Command|messages remove goodbye}.

When you set a message, {Interpunct} shows a preview with its own name in place of the member's.

{Heading|What members see}
A new member sees, for example, "Welcome {Atmention|newbie} (newbie)!" in {Channel|welcome}, and only they are pinged. A goodbye message mentions the member too, but they've left, so they aren't notified.

{Heading|Commands}
{CmdSummary|messages set welcome}
{CmdSummary|messages remove welcome}
{CmdSummary|messages set goodbye}
{CmdSummary|messages remove goodbye}

{Heading|Common problems}
- Your @everyone, role or other mentions disappeared: only people with the Mention Everyone permission can put mentions in these messages.
- Nothing is posted: {Interpunct} lost permission to send messages in that channel, or the channel was deleted. Nothing tells you; set the message again to check.
```

(Autoban: `/help/autoban` and `/errors/autoban/no-words` were already rewritten in src/commands/help.ts — keep as is.)

### Commands

#### `set prefix` · `/set prefix` — `/help/settings/prefix`

- **Summary:** Change the prefix for text commands on this server.
- **Description (rest):** "The default is {Code|ip!}. A prefix can contain spaces; spaces at the start and end are removed. Mentioning {Interpunct} works as a prefix whatever you set, so if you forget yours, use {Code|@inter·punct set prefix ip!}. Slash commands don't use a prefix. The text form also works as {Command|prefix}, and without a new prefix it tells you the current one."
- **Usage:** `set prefix {Required|prefix}`
- **Arguments:**
    - `to` — The new prefix, like ! or ip! (the default is ip!)
- **Examples:**
    - `/set prefix to:!` → "✅ Prefix changed to !.\n> Try it out with `!test`." (recorded: src/docs/examples.ts)
    - `set prefix` (no prefix) → "@you, ❌ The current prefix for this server is ip!. To change it, use `ip!set prefix new_prefix`" (from tests/scenarios/settings.test.ts:59)
    - `/set prefix to:!` without Manage Server → "❌ You need permisison to `Manage Server` to use this command" (only you see it) (recorded: src/docs/examples.ts)
- **Audit:**
    - Hand-written example "Prefix set to !\n{Blockquote|Try it out with !test}" doesn't match the real reply "Prefix changed to !.\n> Try it out with `!test`." (messages.ts:410-412); src/docs/examples.ts already records the real one, so drop the hand-written example.
    - "{Interpunct} set prefix ip!" renders as the bot's name, not a mention, so it isn't a command anyone can type.
    - Slash option "the new bot prefix. default is ip!" is lowercase.
    - Alias `prefix` (settings.ts:77) and the "show current prefix" behaviour aren't documented.

#### `set managebotrole` · `/set manage_bot_role` — `/help/settings/managebotrole`

- **Summary:** Let members with a role change inter·punct's settings.
- **Description (rest):** "Members with the role can use every command that needs Manage Server or the bot manager role, including this one. There is one bot manager role: setting another replaces it. There's no way to remove the setting yet; set it to a role nobody has. In the text form you can give the role by mention, ID or name."
- **Usage:** `set managebotrole {Required|role}`
- **Arguments:**
    - `to` — The role whose members can manage inter·punct
- **Examples:**
    - `set managebotrole @bot managers` → "@you, ✅ set @bot managers" (from tests/scenarios/settings.test.ts:105-115)
- **Common problems:** "You need permisison to `Manage Server` or the role @bot managers" → you don't have the role; ask an admin.
- **Audit:**
    - Usage `set ManageBotRole` uses a different case than the command name; summary "Set a role in which users can manage the bot settings" is unclear about what the role unlocks.
    - Doesn't say it replaces the previous role, that it can't be unset, or that role holders can change the role itself.
    - Slash option "Bot manager role" is a label, not a description.

#### `set showerrors` · `/set show_errors` — `/help/settings/show-errors`

- **Summary:** Choose who sees error messages from text commands.
- **Description (rest):** "always (Everyone in the slash form) shows errors to everyone; admins shows them only to members with Manage Server or the bot manager role; never (Hidden) shows them to nobody. The default is always. With never, a text command that fails does nothing visible. Slash commands always show their errors, privately, to the person who used them. The text form also works as {Command|set show errors}."
- **Usage:** `set showerrors {Required|always, admins or never}`
- **Arguments:**
    - `to` — Who sees errors: Everyone, Admins (Manage Server or the bot manager role) or Hidden
- **Examples:**
    - `set showerrors admins` → "@you, ✅ Bot errors will only be shown to members with the `Manage Server` permission.\n> Unknown command errors will still be shown to all users. To show them for admins or disable them entirely, use `ip!set showunknowncommand admins` or `ip!set showunknowncommand never`" (from tests/scenarios/settings.test.ts:224)
- **Audit:**
    - Summary lowercase; doesn't say it only affects text commands (Info.ts:483 `if (this.raw_interaction) return await this.errorAlways(msg)`), the default, or what "admins" means.
    - Usage `set ShowErrors {Enum|…}` case differs from the command name; values differ between forms (always/admins/never vs Everyone/Admins/Hidden) and the docs don't map them.
    - Slash option "who to show errors to" is lowercase. Alias `set show errors` undocumented.

#### `set showunknowncommand` · `/set show_unknown_command` — `/help/settings/show-unknown-command`

- **Summary:** Choose who is told when a text command doesn't exist.
- **Description (rest):** "always (Everyone) replies to everyone; admins replies only to members with Manage Server or the bot manager role; never (Hidden) ignores unknown commands. The default is always. Text that starts with the prefix followed by something other than a letter, like {Code|ip!$10}, is always ignored. The text form also works as {Command|set show unknown command}."
- **Usage:** `set showunknowncommand {Required|always, admins or never}`
- **Arguments:**
    - `to` — Who is told: Everyone, Admins (Manage Server or the bot manager role) or Hidden
- **Examples:**
    - `set showunknowncommand never` → "@you, ✅ Unknown command messages will be hidden. If a command is not working and not giving any output, try re-enabling unknown command messages with `ip!set show unknown command always`" (from tests/scenarios/settings.test.ts:259)
- **Common problems:** Another bot uses the same prefix and inter·punct keeps saying "Command not found" → set this to never, or change the prefix.
- **Audit:** summary "choose who unknown command errors are shown to" lowercase, jargon; default, values and the non-letter rule (index.ts:383) undocumented; usage case mismatch.

#### `messages set welcome` · `/msgs user_join set` — `/help/messages/set-welcome`

- **Summary:** Post a message in a channel when someone joins the server.
- **Description (rest):** "{Code|\{Mention\}} becomes a mention of the new member (it pings only them) and {Code|\{Name\}} their name: their server nickname, else display name, else username. Setting it again replaces the message. The channel must be a text channel {Interpunct} can send messages in. If you don't have Mention Everyone, other mentions (@everyone, @here, users, roles and channels) are removed from the message. The text form can be several lines; the slash form is one line. The text form also works as {Command|settings events welcome}."
- **Usage:** `messages set welcome {Required|channel} {Required|message}`
- **Arguments:**
    - `channel` — The text channel to post the welcome message in
    - `message` — The message; {Mention} mentions the new member and {Name} is their name
- **Examples:**
    - `messages set welcome #welcome Welcome {Mention} ({Name})!` → "@you, ✅ Welcome message set. Here is an example of what might be sent to #welcome when someone joins:\n\nWelcome @inter·punct (inter·punct)!" (from tests/scenarios/welcome-goodbye.test.ts:36); when newbie joins, #welcome gets "Welcome @newbie (newbie)!"
    - without {Mention}/{Name} → first "@you, ⚠️ To include the username or mention the user who joined, put `{Mention}` or `{Name}` in your message." (from tests/scenarios/welcome-goodbye.test.ts:100)
- **Common problems:** "I do not have permissions to send messages in #channel." → give inter·punct Send Messages there. "To include arbitrary mentions in the welcome message, you must have permission to MENTION_EVERYONE." → your mentions were removed; someone with Mention Everyone must set it.
- **Audit:**
    - Example input says `messages set goodbye` for the welcome command, and its output uses "person joining"; the real preview uses inter·punct's own name and mention (channelmanagement.ts:813-822).
    - Summary lowercase; `\{Name\}`/`\{Mention\}` explained only by "usernames/mentions"; which name {Name} uses isn't said (index.ts:548).
    - Mention stripping, the text-channel requirement and the one-line slash limit aren't documented.
    - Slash option "Join message. Mention or Name in curly brackets is replaced by the joiner." avoids writing {Mention}; "joiner" is odd.

#### `messages remove welcome` · `/msgs user_join off` — `/help/messages/remove-welcome`

- **Summary:** Stop posting a message when someone joins.
- **Description (rest):** ""
- **Usage:** `messages remove welcome`
- **Arguments:** none
- **Examples:** `messages remove welcome` → "@you, ✅ Welcome message removed." (from tests/scenarios/welcome-goodbye.test.ts:216)
- **Audit:** summary "disable the welcome message" lowercase; slash name `off` vs text `remove`.

#### `messages set goodbye` · `/msgs user_leave set` — `/help/messages/set-goodbye`

- **Summary:** Post a message in a channel when someone leaves the server.
- **Description (rest):** "It's also posted when someone is kicked or banned. {Code|\{Mention\}} becomes a mention of the member (they've left, so it doesn't notify them) and {Code|\{Name\}} their display name, else username (not their server nickname). Setting it again replaces the message. The rules for the channel and mentions are the same as for {Command|messages set welcome}. The text form also works as {Command|settings events goodbye}."
- **Usage:** `messages set goodbye {Required|channel} {Required|message}`
- **Arguments:**
    - `channel` — The text channel to post the goodbye message in
    - `message` — The message; {Mention} mentions the member who left and {Name} is their name
- **Examples:** `messages set goodbye #welcome Bye {Name} ({Mention})` → "@you, ✅ Goodbye message set. Here is an example of what might be sent to #welcome when someone leaves:\n\nBye inter·punct (@inter·punct)"; when leaver leaves: "Bye leaver (@leaver)" (from tests/scenarios/welcome-goodbye.test.ts:260)
- **Audit:** hand-written example uses "person leaving", not the real preview; summary lowercase; kicks/bans and the different {Name} (index.ts:678) undocumented; slash option "…replaced by the leaver".

#### `messages remove goodbye` · `/msgs user_leave off` — `/help/messages/remove-goodbye`

- **Summary:** Stop posting a message when someone leaves.
- **Description (rest):** ""
- **Usage:** `messages remove goodbye`
- **Arguments:** none
- **Examples:** `messages remove goodbye` → "@you, ✅ Goodbye message removed." (from tests/scenarios/welcome-goodbye.test.ts:287)
- **Audit:** summary "disable the goodbye message" lowercase.

#### `autoban add` · text only — `/help/administration/autoban/add`

- **Summary:** Ban members who join with any of these words in their name.
- **Description (rest):** "Put each word on its own line after the command. The words are added to the list; upper and lower case don't matter, and a word matches anywhere in a name. Who can use it: Ban Members, and Manage Server or the bot manager role. {Interpunct} needs Ban Members, and its highest role must be above the member's roles."
- **Usage:** `autoban add {Required|words, one per line}`
- **Arguments:**
    - `words` — The words to ban, one per line, starting on the line after the command
- **Examples:** `autoban add` + lines `twitch.tv`, `discord.gg` → "@you, ✅ Users with these words in their name (not case-sensitive) will be banned when they join the server:\n(new) - twitch.tv\n(new) - discord.gg" (from tests/scenarios/settings.test.ts:293)
- **Common problems:** "Put the words on the lines after `ip!autoban add`, one word per line." → the words must start on a new line (already the `/errors/autoban/no-words` page).
- **Audit:** example input has "discord.dg" and the output lacks the "(new)" markers the real reply has (settings.ts:192); `extendedDescription` "Banning words that are very short can get many users banned" is now on `/help/autoban`; summary lowercase with "username" (it's the display name, index.ts:555).

#### `autoban list` · text only — `/help/administration/autoban/list`

- **Summary:** List the words that get members banned when they join.
- **Description (rest):** "Who can use it: Manage Server or the bot manager role (Ban Members isn't needed)."
- **Usage:** `autoban list`
- **Arguments:** none
- **Examples:** `autoban list` → "@you, Users with these words in their name (not case-sensitive) will be banned when they join the server:\n- twitch.tv\n- discord.gg\n- free nitro"; with none: "…\n*Autoban is not enabled on this server*" (from tests/scenarios/settings.test.ts:293-330)
- **Audit:** summary "list all name parts" is jargon.

#### `autoban clear` · text only — `/help/administration/autoban/clear`

- **Summary:** Remove every autoban word, which turns autoban off.
- **Description (rest):** "There's no way to remove one word: clear the list and add the others again. Who can use it: Manage Server (or the bot manager role) and Ban Members."
- **Usage:** `autoban clear`
- **Arguments:** none
- **Examples:** `autoban clear` → "@you, ✅ Autoban is now disabled on this server" (from tests/scenarios/settings.test.ts:322)
- **Audit:** summary "disable autoban on the server" doesn't say the words are deleted.

**Not documented for users (hidden/debug/removed)**

- Aliases `prefix`, `set show errors`, `set show unknown command`, `settings events welcome`, `settings events goodbye`: mention in the commands' descriptions (done above); no own pages.

### Hard to document (product issues)

- `set showerrors` only affects text commands; slash errors are always shown (Info.ts:483). Its replies say "members with the `Manage Server` permission" (messages.ts:391, 432) but "admins" also includes the bot manager role (Info.ts:489-491, `theyHavePermsToManageBot`).
- `set showerrors never` also hides permission errors, so a member's command silently does nothing (settings.test.ts:243-248).
- The bot manager role can't be removed (settings.ts:22-42, Database.ts:376-378), and its holders can reassign it.
- Value names differ between forms: text always/admins/never, slash choices Everyone/Admins/Hidden (SlashCommandManager.ts:1057-1076); command names differ too (`set showerrors` vs `/set show_errors`, `messages … welcome` vs `/msgs user_join`, `remove` vs `off`).
- No command shows the current settings (only `set prefix` with nothing after it shows the prefix).
- Welcome/goodbye failures are silent: a deleted channel, a non-text channel or lost permissions go to `db.addError`, which does nothing (Database.ts:596-600; index.ts:618-645), and `createMessage` errors are swallowed by `perr`.
- `messages set welcome #channel` with no text is accepted (`nr.a.words()` allows empty, argumentparser.ts:458-460) and stores an empty message that can't be posted (from code; not tested).
- `{Name}` means different things on join (nickname first, index.ts:548) and leave (global name or username, index.ts:678).
- The slash `message` option is a one-line string (SlashCommandManager.ts:1002 "TODO update when discord adds multiline support"), so multi-line welcome messages are text-only.
- Setting a welcome in an announcement or voice channel fails with "Cannot send messages in a 5 channel" — `channel.type` is a number (channelmanagement.ts:633-635).
- Autoban: text only; can't remove one word; duplicates are stored and every copy gets "(new)" (settings.ts:184-195); only checks the name at join; a ban it can't do is silent (index.ts:577-581 → no-op `addError`).

## G8 channel tools

### Pages

**`/help/channels`** — rewrite.

- Title: Channels
- Summary: Purge messages, set any slowmode, send to several channels, keep a message at the bottom

```dg
{Title|Channels}
Tools for keeping channels tidy: delete a batch of messages, set a slowmode Discord's menu doesn't offer, post one message in several channels, and keep a message at the bottom of a channel.

{Heading|Commands}
{CmdSummary|purge}
{CmdSummary|slowmode set}
{CmdSummary|send}
{CmdSummary|pinbottom}
{CmdSummary|spoiler}

{Heading|Related}
{LinkSummary|/help/autodelete}
{LinkSummary|/help/messages}

{Heading|Common problems}
- {Command|purge} does nothing or fails: {Interpunct} needs Manage Messages in the channel.
- {Command|slowmode set} fails: {Interpunct} needs Manage Channels, and the slowmode can be at most 6 hours.
- {Command|send} or {Command|pinbottom} skips a channel: {Interpunct} needs to see the channel and send messages in it.
```

### Commands

#### `purge` · `/purge` — `/help/channels/purge`

- **Summary:** Delete the last messages in this channel, skipping pinned ones.
- **Description (rest):** "Pinned messages count toward the number but are kept. In the text form, your command message is one of them. Messages older than about two weeks are deleted one at a time, which is slower; {Interpunct} shows a progress message meanwhile. {Interpunct} needs Manage Messages in the channel."
- **Usage:** `purge {Required|message count}`
- **Arguments:**
    - `count` — How many messages to delete, from 1 to 100
- **Examples:**
    - `/purge count:3` → "✅ Succesfully deleted 3 messages." (recorded: src/docs/examples.ts)
    - `purge 4` with one pinned among them → "@you, ✅ Succesfully deleted 3 messages. (Skipped 1 pinned messages)" (from tests/scenarios/channels.test.ts:41)
    - `purge 101` → "@you, ❌ Message limit must be between 1 and 100" (from tests/scenarios/channels.test.ts:84)
- **Common problems:** "…does not have some of the permissions it needs to run this command" → give inter·punct Manage Messages in the channel.
- **Audit:**
    - "Purge messages in a channel" repeats the name; doesn't say the command message counts in the text form, that pins count toward the number, the 1–100 limit, or that the bot needs Manage Messages (not in `perms`, channelmanagement.ts:88).
    - Hand-written example "Succesfully deleted 1 message." is wrong: the reply always says "messages" (messages.ts:607) and the help shows it in `/help command:purge`.
    - The recorded text example in website/src/generated/examples.json shows the progress message "Deleting 3 messages..." as the reply, not the final one (the recorder takes the first bot message); fix the recorder or wait for the success reply.
    - Slash option "Number of messages to purge" lacks the range.

#### `slowmode set` · `/slowmode set` — `/help/channels/slowmode/set`

- **Summary:** Set a channel's slowmode to any time up to 6 hours, like 5s or 45m.
- **Description (rest):** "Discord's menu only offers a few values; this takes any time, rounded up to whole seconds. Set it to 0s to turn slowmode off. It works on text channels only. {Interpunct} needs Manage Channels."
- **Usage:** `slowmode set {Required|channel} {Required|duration}`
- **Arguments:**
    - `channel` — The text channel to set slowmode in
    - `duration` — How long members wait between messages, like 5s or 45m, up to 6h (0s turns it off)
- **Examples:**
    - `slowmode set #general 5s` → "@you, ✅ Slowmode for #general set to 5 seconds." (recorded: src/docs/examples.ts)
    - `slowmode set #other 45 minutes` → "@you, ✅ Slowmode for #other set to 45 minutes." (from tests/scenarios/channels.test.ts:138)
    - `slowmode set #other 1500ms` → "…set to 2 seconds." (from tests/scenarios/channels.test.ts:112)
- **Common problems:** "Slowmode can only be set on text channels." → pick a text channel (not announcement, voice or forum).
- **Audit:**
    - Description is 170+ characters, so the slash description is cut to "…(such as 1 second, 45 minute…" (SlashCommandManager.ts:1465-1466; boot snapshot).
    - "minimum of 1 second, set to 0 to disable": `0` alone is rejected by the duration parser (needs a unit, argumentparser.ts:416-421); `0s` works and replies "set to 0ms." (durationFormat(0), durationFormat.ts:81).
    - "Maximum of 6 hours" isn't checked by the bot (channelmanagement.ts:217-222); Discord's error then shows as a generic permission error.
    - Example output "set to 1 second, 000ms" is wrong: real is "set to 1 second." (durationFormat.ts:82 only adds ms when non-zero).
    - Usage placeholders `{Channel|channel}` `{Duration|duration}`; the old `@CommandDocumentation` comment block (channelmanagement.ts:173-186) documents a `channel slowmode disable` that doesn't exist — delete it.

#### `send` · text only — `/help/channels/send`

- **Summary:** Send the same message to several channels at once.
- **Description (rest):** "Mention every channel to send to; the mentions can go anywhere in the command. All mentions (channels, members, roles, @everyone and @here) are removed from the message that's sent. Only text channels work. You need Manage Channels. The old name {Command|channels sendMany} still works."
- **Usage:** `send {Required|channels} {Required|message}`
- **Arguments:**
    - `channels` — The channels to send to, as channel mentions
    - `message` — The text to send (mentions are removed)
- **Examples:**
    - `send #other #third hello @everyone @member` → "@you, ✅ Your message was sent to #other and #third." (the channels get " hello ") (from tests/scenarios/channels.test.ts:177)
    - `send hi` → "@you, ❌ **No channels were tagged!**\nTo send a message to multiple channels, tag every channel you want to send the message to, like this:\n`\nip!send This is my great message! #rules #general\n`\n> More Info: <https://interpunct.info/sending-messages-to-multiple-channels>" (from tests/scenarios/channels.test.ts:245)
- **Common problems:** "It could not be sent to #channel. Maybe inter·punct does not have permission to Read and Send Messages there?" → give it View Channel and Send Messages there.
- **Audit:** summary lacks a period; example output omits "and" and the period (real: messages.ts:671-677 uses `andlist`); mention stripping and the text-channel limit aren't documented; usage `{Channel|list-of-channels}`/"message to send" aren't nouns.

#### `pinbottom` · `/msgs pinbottom` — `/help/channels/pinbottom`

- **Summary:** Keep a message at the bottom of a channel by reposting it after new messages.
- **Description (rest):** "After someone sends a message in the channel, {Interpunct} posts your message again and deletes its previous copy, at most once every 5 seconds. The first copy appears after the next message in the channel. Each channel can have one; setting another replaces it. To stop, use the command with the channel and no message. If you don't have Mention Everyone, mentions are removed from the message. Who can use it: Manage Server or the bot manager role."
- **Usage:** `pinbottom {Required|channel} {Optional|message}`
- **Arguments:**
    - `channel` — The channel to keep the message in
    - `message` — The message to keep at the bottom (leave empty to stop)
- **Examples:** `pinbottom #other Read the rules!` → "@you, ✅ Success!"; after the next message in #other, inter·punct posts "Read the rules!" (from tests/scenarios/channels.test.ts:262)
- **Common problems:** "I do not have permissions to send messages in #channel." → give inter·punct Send Messages there. "To include mentions in the pinned message, you must have permission to MENTION_EVERYONE." → your mentions were removed.
- **Audit:** summary "{Interpunct} will send a message…" has markup and future tense, no period; usage marks the message required though empty stops it; the 5-second throttle, the delayed first post and mention stripping aren't documented; slash option "Message to pin" doesn't say how to stop; "pin" is misleading (it doesn't use Discord pins).

#### `spoiler` · `/spoiler` — `/help/depricated/spoiler` (path is wrong: the command isn't deprecated; suggest `/help/channels/spoiler` when ported)

- **Summary:** Post an image or file as a spoiler.
- **Description (rest):** "The slash form posts your file as a spoiler. In the text form, attach one file to your command and add text if you like: {Interpunct} deletes your message and posts \"@you sent a spoiler:\" with your text and the file both hidden as spoilers. The text form needs {Interpunct} to have Manage Messages in the channel."
- **Usage:** `spoiler {Optional|text}` (with one file attached)
- **Arguments:**
    - `image` — The image or file to post as a spoiler
- **Examples:**
    - `/spoiler image:cat.png` → "Spoiler" with the file SPOILER_cat.png (public) (from tests/scenarios/slash-commands.test.ts:730)
    - `spoiler secret` with no file → "@you, ❌ Attach an image." (from tests/scenarios/channels.test.ts:339)
- **Audit:** documented under `/help/depricated/` with summary "send a spoiler" though it works; not on any category page; slash description "…helpful for discord mobile users" is dated (mobile can mark spoilers now) and the option says "image" though any file works; the two forms differ (text adds text and deletes the original; slash has no text).

**Not documented for users (hidden/debug/removed)**

- `settings`, `settings prefix`, `settings lists`, `settings discmoji`, `settings rankmoji`, `settings speedrun`, `settings namescreening`, `settings logging`, `settings events`, `settings unknowncommandmessages`, `settings commandfailuremessages`, `settings autospacechannels` (index.ts:217-236, `/help/depricated/…`, summary "depricated"): notices for 3.0 renames. Hide from docs and the sidebar; keep the stubs. Several point at commands that don't exist or have other names: "space channels automatically" (removed), "speedrun <add/remove/default>" (real: `speedrun set`/`speedrun disable`), "emoji" for rankmoji (that became quickrank).
- `spacechannels` (index.ts:154): deprecated → points at `channels spacing`, which is itself removed. Hide; better point straight at the removal text.
- `channels spacing`, `listroles`, `settings listroles`, `settings permreplacements` (`/help/removed/…`, summary "removed"): removal notices. Hide; keep the stubs. `listroles` is registered as `remove("listRoles", "3.0")` so "3.0" is passed as the reason: the reply ends "…version 3.0.\n\n3.0" (index.ts:173, messages.ts:365-370). Also "removed as part of" (double space) and a stray tab in that text.
- Alias `channels sendMany` → `send`: mention in `send` (done above).

### Hard to document (product issues)

- `purge 0` replies "A message limit must be given, such as `ip!purge 25`" (messages.ts:593 tests `!messageLimit`), not "between 1 and 100".
- Purge's reply always says "messages" ("deleted 1 messages", messages.ts:607); "Succesfully" is misspelled in a user-facing reply.
- Purge doesn't check the bot's Manage Messages first; a failure shows the generic "does not have some of the permissions" error (NewRouter.ts:255-264) and the progress message is left behind.
- Text purge counts the command message, slash doesn't: the same number deletes different messages.
- Every Discord API error from an old-router command (e.g. slowmode over 6 h) is reported as "does not have some of the permissions it needs" (NewRouter.ts:255), which is misleading.
- `send`'s error replies link to interpunct.info pages that don't exist (`/sending-messages-to-multiple-channels`, messages.ts:672, 697, 711); `/command-cannot-be-used-in-pms` (messages.ts:327) too.
- `send` strips every mention, even for people with Mention Everyone (channelmanagement.ts:582), unlike welcome and pinbottom.
- Pinbottom: nothing is posted when you set it (channels.test.ts:265 NOTE); setting a new text first reposts the old one (channelmanagement.ts:906-916 calls `sendPinBottom` before saving); stopping it replies "Success!" and leaves the last copy in the channel, since `lastestPinBottom` is cleared without deleting it (channelmanagement.ts:925) — from code, not tested.
- "Cannot send messages in a 5 channel. Please select a text channel." prints the numeric channel type (channelmanagement.ts:633-635).
- The text and slash spoilers behave differently (text deletes your message and keeps your text; slash posts only "Spoiler"), and the text form insists on exactly one attachment with "Attach an image." even for other files (index.ts:136-137).
- Deprecation notices name commands that don't exist (index.ts:221-236) and the `listRoles` notice is garbled (index.ts:173).

## G9 message tools

### Pages

No category page in this group: `sendmsg`, `editmsg` and `viewmsgsource` are listed on `/help/fun` (owned by G10), with the line about the right-click menu. Suggest G10 keeps them there or moves them to `/help/channels`; the line should read: "Right-click (or tap and hold) a message, then Apps → interpunct, to edit one of {Interpunct}'s messages or view a message's source." Keep as is otherwise.

### Commands

#### `sendmsg` · `/msgs send` — `/help/sendmsg`

- **Summary:** Write a message in an editor and have inter·punct send it in this channel.
- **Description (rest):** "The message can be up to 2000 characters and never pings anyone. The slash form opens the editor right away; the text form replies with a Write button that opens it. You need Manage Messages in the channel, also when you press Write or send the editor."
- **Usage:** `sendmsg`
- **Arguments:** none
- **Examples:**
    - `sendmsg` → "@you, Press **Write** to write your message; I'll send it in this channel." with a Write button; after writing: "✅ Sent!" (only you see it) (from tests/scenarios/message-tools.test.ts:96-135)
    - `/msgs send` → the "Send a message" editor opens (from tests/scenarios/message-tools.test.ts:552)
- **Common problems:** "Message-creator codes are no longer supported." → the old codes are gone; press Write and type the message.
- **Audit:** summary has markup ({Interpunct}) so the slash form overrides it with its own "Write a message in an editor; I send it in this channel" (SlashCommandManager.ts:1127-1131), which says "I" and lacks a period; the 2000-character limit, no-ping behaviour and the button's permission check aren't documented; no examples.

#### `editmsg` · `/msgs edit` — `/help/editmsg`

- **Summary:** Edit a message inter·punct sent, in an editor.
- **Description (rest):** "Give a link to the message (Copy Message Link). You need Manage Messages in that message's channel. The slash form opens the editor right away; the text form replies with an Edit button. The editor holds up to 4000 characters, and the edited message can have up to 2000. Only the text changes; embeds and buttons stay, and the edit never pings anyone. You can also right-click the message and choose Apps → interpunct → Edit."
- **Usage:** `editmsg {Required|message link}`
- **Arguments:**
    - `message_link` — A link to the message (Copy Message Link); it must be one inter·punct sent
- **Examples:**
    - `editmsg <link>` → "@you, Press **Edit** to edit <link>" with an Edit button; after editing: "✅ Edited!" (only you see it) (from tests/scenarios/message-tools.test.ts:303)
    - link to someone else's message → "❌ The message you linked was sent by @member, but I can only edit my own messages." (from tests/scenarios/message-tools.test.ts:599-632)
- **Common problems:** "You need permission to Manage Messages in #channel in order to edit my message." → you need Manage Messages where the message is.
- **Audit:** summary "editmsg [link to a message from {Interpunct}]." repeats the usage instead of saying what it does; the extended description is about getting a link; permission, limits and the menu aren't documented; slash option "Link to one of my messages" says "my".

#### `updatemsg` · text only — `/help/updatemsg`

- **Summary:** Edit a message inter·punct sent, in an editor (same as editmsg).
- **Description (rest):** "Works like {Command|editmsg}. Text after the link (an old message-creator code) is ignored."
- **Usage:** `updatemsg {Required|message link}`
- **Arguments:**
    - `message_link` — A link to the message (Copy Message Link); it must be one inter·punct sent
- **Examples:** `updatemsg <link> {code}` → "@you, Message-creator codes are no longer supported. Press **Edit** to edit <link>" (from tests/scenarios/message-tools.test.ts:197)
- **Audit:** a duplicate of editmsg with its own page; recommend making it an alias of `editmsg` (no page) in the port; `perms: {}` hides that it needs Manage Messages (checked in the body by `confirmEditable`, fun.ts:840-868).

#### `viewmsgsource` · `/msgs source` — `/help/viewmsgsource`

- **Summary:** Get a message's text with its formatting, as a file.
- **Description (rest):** "Works on any message in this server; you need View Channel and Read Message History in its channel. Only the text is included, not embeds or attachments. The slash form and the right-click menu (Apps → interpunct → View source) reply so only you see it; the text form posts the file in the channel for everyone."
- **Usage:** `viewmsgsource {Required|message link}`
- **Arguments:**
    - `message_link` — A link to the message (Copy Message Link)
- **Examples:**
    - `viewmsgsource <link>` → "@you, Message source:" with source.md containing `some **markdown**` (from tests/scenarios/message-tools.test.ts:461)
    - `/msgs source message_link:<link>` → "Message source:" with source.md (only you see it) (from tests/scenarios/message-tools.test.ts:636)
- **Common problems:** "You need permission to Read Messages + Read Message History in #channel in order to view the message source.." → you can't read that channel.
- **Audit:** summary "viewmsgsource [link to a message]. it will give you…" repeats the usage and is lowercase; doesn't say the text form is public and the slash form private; the error text has "Read Messages" (Discord's name is View Channel) and ".." (fun.ts:1050-1056).

#### message menu · slash only (message context menu "interpunct") — no docs path (suggest documenting on `/help/editmsg` and the `/help/fun` line)

- **Summary:** Show what inter·punct can do with a message: Edit or View source.
- **Description (rest):** "Right-click (or tap and hold) a message, then Apps → interpunct. Only you see the menu. Edit appears on {Interpunct}'s own messages if you have Manage Messages there; View source appears if you can read the channel. Each button checks your permission again when you press it."
- **Usage:** none (context menu)
- **Arguments:** none
- **Examples:** on one of inter·punct's messages → "What do you want to do with <link>?" with Edit and View source buttons (from tests/scenarios/message-tools.test.ts:688)
- **Common problems:** "There's nothing I can do with this message." → none of the actions apply to you for that message.
- **Audit:** only documented by one sentence on `/help/fun`; the menu entry's name is "interpunct", not "inter·punct" (messageActions.ts:16), which the docs should say exactly.

**Not documented for users (hidden/debug/removed)**

- none.

### Hard to document (product issues)

- `viewmsgsource`'s text form posts a message's content publicly in the current channel (fun.ts:1083-1091), while the slash form and menu are private; a member can copy text from a channel others can't read into one they can, if they themselves can read both.
- `updatemsg` and `editmsg` are the same command with two pages (fun.ts:995-1036).
- Slash descriptions for /msgs send/edit/source are hard-coded in the router in the bot's voice ("I send it", "one of my messages", SlashCommandManager.ts:1127-1148), separate from the docs descriptions, so the two drift.
- Permission errors in these commands use different wordings and typos ("permisison", fun.ts:741; "Read Messages + Read Message History … source..", fun.ts:1056).
- A message with only an embed opens an empty editor that requires at least 1 character (fun.ts:940-966), so saving adds text to it; there's no way to edit embeds.

## G10 fun

### Pages

**`/help/fun`**: title "Fun"; summary: "Reminders, votes and other small commands".

```dg
{Title|Fun}

{Interpunct} has small commands for your members: some useful, like reminders and votes, and some just for fun. For games, see {LinkDocs|/help/games}.

{Heading|Turning fun off}
Fun commands and games are on by default. To turn them off for the whole server:
1. Run {Command|fun} with disable. You need Manage Server or the bot manager role.
2. Members who use a fun command, a game or the panel commands now get "Fun is not allowed on this server."
3. Run {Command|fun} with enable to turn them back on.

{CmdSummary|fun}

{Heading|Useful}
{CmdSummary|remindme}
{CmdSummary|vote}
{CmdSummary|vote2}
{CmdSummary|members}
{CmdSummary|userinfo}
{CmdSummary|time}
{CmdSummary|calculator}
{CmdSummary|stats}

{Heading|Messages}
{CmdSummary|sendmsg}
{CmdSummary|editmsg}
{CmdSummary|viewmsgsource}
Right-click (or tap and hold) a message, then Apps → interpunct, for a menu of these: Edit on my messages, View source on any message.

{Heading|Just for fun}
{CmdSummary|ping}
{CmdSummary|needle}
{CmdSummary|bubblewrap}
{CmdSummary|minesweeper}
{CmdSummary|inspirobot}
{CmdSummary|award}
{CmdSummary|color}
{CmdSummary|tiny}
{CmdSummary|small}

{Heading|Common problems}
- "Fun is not allowed on this server.": an admin turned fun off with {Command|fun}.
- A reminder never arrived: {Interpunct} sends reminders by DM, so you need DMs from server members allowed in a server you share with {Interpunct}.
```

(The Messages section is G9's: keep whatever G9 decides for those lines.)

**`/help/tutorial`**, **`/help/tutorial/cube`**: keep as is (the joke page behind `cube`). Only change: title "tutorials" → "Tutorials" and summary "tutorials" → "Tutorials".

**`/help/fun/timer/too-long`** (error page): delete. It belongs to the `timer` command, which is commented out (fun.ts:484-552), so nothing can show it.

### Commands

#### `remindme` · `/remindme` — `/help/fun/remindme`

- **Summary:** Get a DM from inter·punct with your message after the time you choose.
- **Description (rest):** It works only in a server. The reminder links back to where you set it (text form) or names the channel and time (slash form). The slash form's confirmation is shown only to you. Reminders survive restarts; a reminder that comes due while {Interpunct} is offline is sent late, with a note saying so. You can't list or cancel your reminders. The slash form works even when fun is turned off; the text form doesn't.
- **Usage:** `remindme {Required|time} {Optional|message}`
- **Arguments:**
    - `when` — How long from now, like 10m, 2h or 1d 12h
    - `message` — What to remind you about (required in the slash form)
- **Examples:**
    - `remindme when:1s message:drink water` → "Reminder set for <time> (<relative time>)" (only you see it), then a DM: "Reminder in #general from <time>: > drink water" (from tests/scenarios/slash-commands.test.ts)
    - `remindme 1d stretch` → DM after a day: "Reminder: <link to your message> > stretch" (from tests/scenarios/timed-events.test.ts)
- **Common problems:**
    - Slash: a time it can't read → "× Error: error in argument [missing number]: missing number" (from tests/scenarios/slash-commands.test.ts). Use a number and a unit, like 1h 10m.
    - Text: "Usage: `ip!remindme duration eg. 10h 5min [message]`" (from tests/scenarios/security.test.ts)
    - No DM arrived: allow DMs from server members. A failed DM isn't reported (TimedEventsAt2.ts:349-355).
- **Audit:** The example "Reminder set for 10 years." is outdated; the real reply is "Reminder set for <t:…> (<t:…:R>)" (fun.ts:1477-1483). The docs say "pm". The slash description "A message to yourself in the future. It's almost like time travel." isn't a summary. The usage uses `{Duration|when}` instead of `{Required|…}`. The slash option text "Example: 1hr 10min" doesn't follow the argument style. Not documented: guild-only, how the two forms' DMs differ, no cancel.

#### `vote` (text only) — `/help/fun/vote`

- **Summary:** Post a statement that members vote for or against with reactions.
- **Description (rest):** {Interpunct} posts "VOTE:" and your statement, adds 👍 and 👎, and keeps the count and percentage up to date. Voting ends 60 seconds after the last reaction. {Interpunct} needs Add Reactions.
- **Usage:** `vote {Required|statement}`
- **Arguments:** `statement` — What people vote on
- **Examples:**
    - `vote cats are great`, two 👍 → "VOTE: cats are great (Votes: +2, 100%, Voting ended.)" (from tests/scenarios/long-timers.test.ts)
- **Audit:** The example uses invented numbers ("+143,289", "7,543,829") and an old format without the percentage. "controversial statement" isn't a noun placeholder. The description is lowercase with no period. The 60-second end isn't documented. Reactions → buttons are planned (plans/modernization.md "Buttons over reactions").

#### `vote2` (text only) — `/help/fun/vote2`

- **Summary:** Add thumbs up and thumbs down reactions to your own message so others can vote on it.
- **Description (rest):** {Interpunct} reacts to your command message itself. It doesn't count votes or end the vote.
- **Usage:** `vote2 {Required|statement}`
- **Arguments:** `statement` — What people vote on
- **Examples:**
    - `vote2 tabs are better` → 👍 and 👎 reactions on your message (from tests/scenarios/message-tools.test.ts)
    - `vote2` → "Usage: `ip!vote2 <contraversial statement>`" (from tests/scenarios/message-tools.test.ts)
- **Audit:** "contraversial" is a typo in the usage (fun.ts:690), and it shows in error replies. "allows other people to vote on your message" doesn't say how it differs from `vote`.

#### `members` (text only) — `/help/fun/members`

- **Summary:** Count the members of this server, or the members who have a role.
- **Description (rest):** With a role, it also shows what share of the server has it. If several roles have that name, you get one line for each.
- **Usage:** `members {Optional|role}`
- **Arguments:** `role` — Count only members with this role
- **Examples:**
    - `members` → "This server has 4 members" (from tests/scenarios/message-tools.test.ts)
    - `members cool` → "This server has 1 members with the role @cool (25.0%)" (from tests/scenarios/message-tools.test.ts)
- **Audit:** The examples use invented numbers ("1,740", "4.77%") and a period that the real reply doesn't have. The placeholder `{Optional|{Role|role}}` is nested markup. In DMs it replies "something something pms" (fun.ts:576).

#### `userinfo` (text only) — `/help/fun/userinfo`

- **Summary:** Show when someone joined Discord and when they joined this server.
- **Description (rest):** ""
- **Usage:** `userinfo {Required|user}`
- **Arguments:** `user` — Who to look up
- **Examples:**
    - `userinfo @owner` → "Info about @owner / Joined discord <relative> <date> / Joined this server <relative> <date>" (from tests/scenarios/message-tools.test.ts)
- **Audit:** "gives some user info" is vague. The placeholder `{Atmention|someuser}` is nested markup. Unverified: a user who isn't a member of the server probably crashes with an internal error (`members.resolve(ussr)!`, fun.ts:720).

#### `time` (text only) — `/help/time`

- **Summary:** Show the current date and time, in each reader's own time zone.
- **Description (rest):** {Interpunct} replies with a Discord timestamp, which Discord shows in each reader's time zone.
- **Usage:** `time`
- **Arguments:** none
- **Examples:**
    - `time` → "<t:…>", shown as the current date and time (from tests/scenarios/message-tools.test.ts)
    - `time ET` → "timezones are not implemented yet :(" (from tests/scenarios/message-tools.test.ts)
- **Audit:** The description is "time". The example "Fri, 18 Dec 2020 06:33:28 GMT" is outdated; the reply has been a timestamp since fun.ts:290. `{Optional|timezone}` advertises a feature that isn't there. The docs path is /help/time, not /help/fun/time.

#### `stats` (text only) — `/help/fun/stats`

- **Summary:** Show how many servers inter·punct is in, how long it has been running and how fast it answered.
- **Description (rest):** ""
- **Usage:** `stats`
- **Arguments:** none
- **Examples:**
    - `stats` → "**Statistics**: / Servers: N total, N on this shard (id N). Serving about N users. / Uptime: … / Shards: / Handled in: Nms." and then an edit adds "Took … to send this message." (from tests/scenarios/message-tools.test.ts)
- **Audit:** The example is outdated ("Took 8ms, handling -1 db requests per second", "1834 servers"). The reply shows "shard" jargon and an empty "Shards:" line when there's one process (fun.ts:1403-1414).

#### `ping` · `/ping` — `/help/fun/ping`

- **Summary:** Check that inter·punct is answering; it replies with Pong.
- **Description (rest):** One time in ten it misses instead.
- **Usage:** `ping`
- **Arguments:** none
- **Examples:**
    - `ping` → "Pong!", or "\*misses\*" (from code: fun.ts:83-86). Not in a test; add to src/docs/examples.ts (random 10% miss).
- **Audit:** "Play a game of ping pong against inter·punct." hides that people use it to check the bot is up. Gated by fun, so it fails as a health check when fun is off.

#### `pong` (text only) — `/help/fun/pong`

- **Summary:** Reply Ping!, the other way around from ping.
- **Description (rest):** One time in ten it misses instead.
- **Usage:** `pong`
- **Arguments:** none
- **Examples:** `pong` → "Ping!" (from code: fun.ts:104)
- **Audit:** "pong ping" reads like a typo.

#### `needle` (text only) — `/help/fun/needle`

- **Summary:** Find the one needle hidden among the spoiler-tagged haystacks.
- **Description (rest):** Open the spoilers until you find the one that shows |||||.
- **Usage:** `needle`
- **Arguments:** none
- **Examples:** `needle` → "Find the needle (|):" and 190 spoilers (from code: fun.ts:121-127)
- **Audit:** No example. It doesn't say how to play.

#### `bubblewrap` (text only) — `/help/fun/bubblewrap`

- **Summary:** Post a sheet of bubble wrap to pop by opening spoilers.
- **Description (rest):** One of the 80 bubbles says Pöp.
- **Usage:** `bubblewrap`
- **Arguments:** none
- **Examples:** `bubblewrap` → 10 rows of "||Pop||" spoilers (from code: fun.ts:148-159)
- **Audit:** The description "Bubblewrap." repeats the name.

#### `minesweeper` (text only) — `/help/fun/minesweeper`

- **Summary:** Post a minesweeper board made of spoiler tags.
- **Description (rest):** Open spoilers to uncover squares; the top-left corner is uncovered for you. By default the board is 13×15, medium, with emoji. Add any of: a difficulty (easy, medium, hard, veryhard, epic, ultra), a mine percentage like 20%, a size like 10x10 (at most 25x25), a theme (emojis, numbers, customemojis), flag, group. Big boards can be too long for one message and fail.
- **Usage:** `minesweeper {Optional|options}`
- **Arguments:** `options` — Any of: a difficulty, a mine percentage like 20%, a size like 10x10, a theme, flag, group
- **Examples:** `minesweeper` → a spoiler board, then "**13**x**15** | theme: **emojis** | difficulty: **medium** (15%) | N mines" (from code: fun.ts:1617-1623; the test only checks for spoilers)
- **Audit:** No options are documented. The usage error (messages.ts:507-516) gives wrong defaults: it says "customemojis" and "10x10", but the code uses emojis and 13x15 (fun.ts:1592-1594). It links interpunct.info/minesweeper. The example is a screenshot. Big boards fail (comment at fun.ts:1627). What flag and group do for the player is unclear.

#### `inspirobot` (text only) — `/help/inspirobot`

- **Summary:** Post a random inspirational poster from inspirobot.me.
- **Description (rest):** The text form also answers to inspireme.
- **Usage:** `inspirobot`
- **Arguments:** none
- **Examples:** `inspireme` → an image, inspiration.png (from tests/scenarios/message-tools.test.ts)
- **Audit:** Lowercase description. The docs path is /help/inspirobot, not /help/fun/…. The alias isn't documented.

#### `award` (text only) — `/help/fun/award`

- **Summary:** Give someone a certificate-style award with your own text.
- **Description (rest):** ""
- **Usage:** `award {Required|user} {Required|award}`
- **Arguments:** `user` — Who gets the award; `award` — What the award is for
- **Examples:** `award @owner best owner` → "Congratulations @owner, You have been granted the award: **best owner** for all your dedication and hard work!" in a banner (from tests/scenarios/fun.test.ts)
- **Audit:** The usage nests markup (`{Required|{Atmention|who}}`), and "award text..." isn't a noun. No example.

#### `color` (text only) — `/help/fun/color`

- **Summary:** Show a square of a color from its hex code.
- **Description (rest):** ""
- **Usage:** `color {Required|hex code}`
- **Arguments:** `hex code` — The color, like #ff8800
- **Examples:** `color #ff8800` → "Color #ff8800: https://dummyimage.com/300x300/%23ff8800/fff&text=%23ff8800" (from tests/scenarios/fun.test.ts)
- **Audit:** Lowercase description. Any word is accepted without checking (fun.ts:305), so a bad code gives a broken image link.

#### `tiny` (text only) — `/help/fun/tiny`

- **Summary:** Rewrite your text in tiny superscript letters.
- **Description (rest):** ""
- **Usage:** `tiny {Required|text}`
- **Arguments:** `text` — The text to shrink
- **Examples:** `tiny Hello World` → "ᴴᵉˡˡᵒ ᵂᵒʳˡᵈ" (from tests/scenarios/fun.test.ts)
- **Audit:** The summary has Unicode decoration ("ᵗᶦⁿʸ") that Discord shows oddly in lists. "text..." placeholder.

#### `small` (text only) — `/help/fun/small`

- **Summary:** Rewrite your text in small capital letters.
- **Description (rest):** ""
- **Usage:** `small {Required|text}`
- **Arguments:** `text` — The text to rewrite
- **Examples:** `small Hello World` → "Hᴇʟʟᴏ Wᴏʀʟᴅ" (from tests/scenarios/fun.test.ts)
- **Audit:** Same as tiny.

#### `randomword` · `/play randomword` — `/help/fun/randomword`

- **Summary:** Post a random word as an image; the first member to type it wins a trophy.
- **Description (rest):** You have 10 seconds, and capitalization doesn't matter. If nobody types it in time, {Interpunct} posts the word and wins. Trophies are counted until {Interpunct} restarts. In the slash form, a member with 5 trophies can spend them to choose the word. The text form also answers to rw and random word.
- **Usage:** `randomword`
- **Arguments:** `custom_word` — Your own word instead of a random one, for 5 trophies (slash form only)
- **Examples:**
    - `randomword` → "Quick, type the word!" with an image of the word; the first correct answer gets "Congrats @owner, you typed it first in 812ms. Here is your prize: 🏆" (from tests/scenarios/message-tools.test.ts; time varies)
    - nobody types it → the word, then "Ha! I win / My trophy collection: 🏆" (from tests/scenarios/message-tools.test.ts)
    - `randomword banana` (text) → "Usage: `ip!randomword`" (from tests/scenarios/message-tools.test.ts)
- **Audit:** "the first person to type it wins" is lowercase with no period. The example is a screenshot. Not documented: trophies (in memory, fun.ts:1222), the 10 s limit, and the custom word. The custom-word announcement says "used /randomword with a custom word" (fun.ts:1273), an old command name. The slash option text "A custom word. Costs 5 trophies." has a trailing period.

#### `trivia` · `/play trivia` — `/help/fun/trivia`

- **Summary:** Ask a multiple-choice trivia question; answer with a reaction within 20 seconds.
- **Description (rest):** Questions come from opentdb.com. Anyone in the channel can answer by reacting with the answer's letter; reacting again changes your answer. After 20 seconds, {Interpunct} shows the correct answer and mentions everyone who got it right, fastest first. {Interpunct} needs Add Reactions and Manage Messages in the channel.
- **Usage:** `trivia`
- **Arguments:** none
- **Examples:**
    - `trivia` → "Trivia questions from <https://opentdb.com/> / **Category**: Science & Nature / **Difficulty**: easy", then the question and answers; at the end "**Correct Answer**: 🇼 - Water / **Winners**: @bob and @alice" (from tests/scenarios/reaction-games.test.ts)
- **Common problems:**
    - "I need permission to `add reactions` here to play trivia" or "…`manage messages` here to remove people's reactions in trivia" → give inter·punct those permissions in the channel (from tests/scenarios/reaction-games.test.ts)
    - "Couldn't get a trivia question right now. Try again in a few seconds." (from tests/scenarios/reaction-games.test.ts)
- **Audit:** "play a game of trivia" is lowercase with no period. The example is a screenshot. The permissions and the 20 s limit aren't documented. Reactions → buttons are planned (modernization "Buttons over reactions").

#### `fun` · `/set fun` — `/help/fun/config`

- **Summary:** Turn fun commands and games on or off for this server.
- **Description (rest):** Turning fun off also turns off the panel commands ({Command|newpanel}, {Command|editpanel}, {Command|sendpanel}) and {Command|giverole} and {Command|giveemoji}. Games already posted keep working, and the slash forms of reminders and rock paper scissors aren't affected.
- **Usage:** `fun {Required|enable or disable}`
- **Arguments:** `to` — enable turns fun on, disable turns it off
- **Examples:**
    - `fun disable` → "Fun is no longer allowed on this server." (recorded: src/docs/examples.ts; tests/scenarios/misc.test.ts)
    - `fun enable` → "Fun enabled. > Try it out with `ip!minesweeper`" (the game is random) (from tests/scenarios/misc.test.ts)
- **Audit:** "enables or disables fun and games" doesn't follow the style. The slash option text "allow or deny fun" is vague. The scope isn't documented (panels blocked, slash-only commands not). The enable reply hard-codes `ip!` and a text command (messages.ts:501-506), ignoring the server's prefix.

#### `cube` (text only) — `/help/fun/cube`

- **Summary:** Post a picture of a cube, with a link to the cube tutorial.
- **Description (rest):** ""
- **Usage:** `cube`
- **Arguments:** none
- **Examples:** `cube` → "https://i.imgur.com/HXoUOPN.png > For more info on making cubes, ip!tutorial cube" (from tests/scenarios/**snapshots**/fun.test.ts.snap)
- **Audit:** The description is "cube".

#### `play` (text only) — `/help/fun/play`

- **Summary:** Show a fake music player for the song you name.
- **Description (rest):** It doesn't play anything. To play games, see {LinkDocs|/help/games}.
- **Usage:** `play {Required|song}`
- **Arguments:** `song` — The song to pretend to play
- **Examples:** `play never gonna give you up` → "Now playing: never gonna give you up / 0:01━━━━━━●─────── 0:02 / ⇆ ◁ ❚❚ ▷ ↻" (from tests/scenarios/**snapshots**/fun.test.ts.snap)
- **Audit:** "Plays a song in a fake music player" has no period. The name collides with the slash games group: `ip!play` and `/play` are unrelated.

#### `accept all` (text only) — `/help/fun/accept-all`

- **Summary:** Accept all cookies, in a manner of speaking.
- **Description (rest):** ""
- **Usage:** `accept all`
- **Arguments:** none
- **Examples:** `accept all` → "You made the right choice!" (from tests/scenarios/**snapshots**/fun.test.ts.snap)
- **Audit:** The description is the reply. Recommendation: hide from lists (in-joke).

#### `vdb` (text only) — `/help/fun/vdb`

- **Summary:** Run a command in a pretend debugger.
- **Description (rest):** ""
- **Usage:** `vdb {Optional|command}`
- **Arguments:** `command` — What to type at the debugger prompt
- **Examples:** `vdb apropos word` → the "GNU vdb (VDB) 2.4.1" banner, the command's answer and "(vdb) quit" in a code block (from tests/scenarios/message-tools.test.ts)
- **Audit:** "runs a command in the vdb debugger" doesn't say it's a joke. Recommendation: hide from lists.

#### `botdev` / `notdev` (text only) — `/help/fun/botdev`, `/help/fun/notdev`

- **Summary:** botdev: "Ask for a list of commands (it's a joke)." notdev: same.
- **Description (rest):** ""
- **Usage:** `botdev` / `notdev`
- **Arguments:** none
- **Examples:** `botdev` → "Command `botdev` not found, type `ip!notdev` for a list of commands." (from tests/scenarios/**snapshots**/fun.test.ts.snap); `notdev` → "Command `notdev` not found, type `ip!botdev` for a list of commands." (from tests/scenarios/message-tools.test.ts)
- **Audit:** Both say "Get help", which is wrong. notdev's usage says "botdev" (fun.ts:216). Recommendation: hide from lists.

#### `load` (text only) — `/help/fun/load`

- **Summary:** Show a fake loading message for about 30 seconds, then your message.
- **Description (rest):** {Interpunct} deletes your command message if it can, then edits its reply a few times before showing your text.
- **Usage:** `load {Optional|message}`
- **Arguments:** `message` — What to show when loading finishes
- **Examples:** `load done!` → reply not recorded; add to src/docs/examples.ts (30 s of edits: "Just one moment...", "This is taking a bit longer than expected...", "Please wait, fetching results...", from code: fun.ts:251-257)
- **Audit:** "Fetch results" says nothing. Without a message it shows a success emoji and nothing else: the fallback "Huh, it seems something went wrong." can't be reached (fun.ts:263-265). Recommendation: hide from lists.

#### `snek` (text only) — `/help/fun/snek`

- **Summary:** Post a snake.
- **Description (rest):** ""
- **Usage:** `snek`
- **Arguments:** none
- **Examples:** `snek` → two custom snake emoji (from tests/scenarios/**snapshots**/fun.test.ts.snap)
- **Audit:** The description is "snek". The emoji are from another server and may not show. Recommendation: hide from lists.

#### `eval` (text only) — `/help/fun/eval`

- **Summary:** Pretend to run JavaScript; it only knows a few inputs.
- **Description (rest):** It doesn't run code. It answers 1 + 1, client.guilds.cache.size and a few others, and gives a syntax error for anything else.
- **Usage:** `eval {Required|code}`
- **Arguments:** `code` — The JavaScript to pretend to run
- **Examples:** `eval 1 + 1` → "2" (from code: fun.ts:1822)
- **Audit:** "evaluate javascript" says it really runs code, which is a security worry for admins reading the docs. The example "1824" is an invented number. Recommendation: hide from docs, or keep with the description above.

#### Not documented for users (hidden/debug/removed)

- `timer` error page `/help/fun/timer/too-long`: the command is commented out (fun.ts:484-552). Recommendation: delete the docs page.
- Recommendation: list the joke commands (pong, cube, play, accept all, vdb, botdev, notdev, load, snek, eval) on their command pages only, not on /help/fun.

### Hard to document (product issues)

- The two remindmes differ. Text needs fun on and allows an empty message; slash ignores fun and needs a message. The DM text differs ("Reminder: <link>" vs "Reminder in #channel from <time>:"), and so does the DM-use error ("remindme is not supported in PMs", fun.ts:1456, vs "Not supported in DMs", remindme.ts:34). A bad slash time gives "× Error: error in argument [missing number]: missing number".
- Reminders can't be listed or canceled, and a DM that fails is dropped silently (TimedEventsAt2.ts:349-355, status ERROR).
- What fun disable covers is inconsistent. It blocks panels and the editor's give commands, but not slash /remindme, /play rock_paper_scissors, or clicks on games already posted. It blocks `ping`, the usual "is the bot alive" check.
- Randomword trophies live in memory per process (fun.ts:1222). They reset on restart, so the "costs 5 trophies" option is hard to explain.
- `vote` with no statement posts "VOTE: " (no check, fun.ts:1160). Any reaction, even an unrelated emoji, restarts the 60 s timer (fun.ts:1206-1214). A member can vote both ways.
- `ip!play` (fake music player) and `/play` (games) share a name but do unrelated things.
- `minesweeper`: the usage error contradicts the defaults (messages.ts:507-516 vs fun.ts:1592-1594), and boards over 2000 characters fail.
- `load` without a message shows a bare success emoji (fun.ts:263).
- `members`: "1 members" grammar, and "something something pms" in DMs (fun.ts:576-583).
- `time` takes a time-zone argument it rejects (fun.ts:288-289).
- Docs paths are scattered: /help/time and /help/inspirobot sit at the top level while the other fun commands are under /help/fun/…, and calculator is under /help/test.

## G11 meta & small features

### Pages

#### `/about` (src/commands/about.ts:3)

- **Title:** About inter·punct
- **Summary:** Who runs inter·punct, how to add it to your server, and where to get help.

```dg
{Interpunct} is a Discord bot that helps you run a server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. To see everything it can do, use {Command|help}.

{Heading|Add it to your server}
{Link|https://interpunct.info/invite}
The invite asks only for the permissions most servers need. Some features need more: {LinkDocs|/help/start} lists them.

{Heading|Get help}
Ask on the support server: {Link|https://interpunct.info/support}

{Heading|Source code}
{Link|https://github.com/pfgithub/interpunctbot}
```

Note: `{LinkDocs|/help/start}` assumes the start page in help.ts that lists per-feature permissions (help.ts:38-46). Drop that sentence if the port renames it.

#### `/help/emoji` (src/commands/emoji.ts:6)

- **Title:** Emoji
- **Summary:** Limit one of your server's emojis to members with certain roles.

```dg
{Interpunct} can limit a custom emoji from your server so only members with certain roles can use it. Members without one of those roles can't use the emoji.

{Heading|Set it up}
1. Give {Interpunct} the Manage Expressions permission (Server Settings → Roles).
2. Add a role to the emoji with {Command|emoji restrict}. Run it again to add another role: members with any of the roles can use the emoji.
3. Check which roles can use it with {Command|emoji inspect}.
4. To remove one role, or every limit, use {Command|emoji unrestrict}.

{CmdSummary|emoji restrict}
{CmdSummary|emoji unrestrict}
{CmdSummary|emoji inspect}

{Heading|Common problems}
- "This command requires an emoji": the emoji has to be a custom emoji from this server. Emojis from other servers and Discord's built-in emojis can't be limited.
- Only the first role was added: {Command|emoji restrict} adds one role each time. Run it once per role.
- "There are multiple roles named …": two roles have that name. Mention the role instead of typing its name.
```

#### `/help/log` (src/commands/logging.ts:15)

- **Title:** Logging (removed)
- **Summary:** Message logging was removed from inter·punct.

```dg
{Interpunct} no longer keeps a log of your server's messages. Logging was removed because of changes to Discord's policies. If you need a message log, use another bot.

The {Command|log enable}, {Command|log disable}, {Command|log download} and {Command|log reset} commands only say that logging was removed.

Questions? Ask on the support server: {Link|https://interpunct.info/support}
```

(The second paragraph is what users should see once the four commands give the same notice; see the log entries below. Until then, drop it.)

#### `/help/speedrun` (src/commands/speedrun.ts:36)

- **Title:** Speedrun
- **Summary:** Show world records, runs and rules for one speedrun.com game.

```dg
{Interpunct} shows records and rules for one game on {Link|https://www.speedrun.com|speedrun.com}. An admin picks the game and a default category; then anyone can look up the world record, a place on the leaderboard, a runner's best time, or the rules.

{Heading|Set it up}
1. Find your game on speedrun.com and copy the address of its page, like https://www.speedrun.com/celeste.
2. Use {Command|speedrun set} with that address and the category to show by default, like {Code|speedrun set https://www.speedrun.com/celeste Any%}.
3. Try it with {Command|wr}.

Category names don't depend on case, and the % at the end is optional: {Code|any}, {Code|Any%} and {Code|ANY%} are the same category. Only full-game categories work; level categories don't.

{CmdSummary|speedrun set}
{CmdSummary|wr}
{CmdSummary|leaderboard}
{CmdSummary|pb}
{CmdSummary|speedrun rules}
{CmdSummary|speedrun disable}

{Heading|Common problems}
- "No games found for the abbreviation …": give the game's page address without anything after the game's name (no / or ? at the end), or just the short name from the address, like {Code|celeste}.
- "The category … is not on the selected game": the reply lists the categories you can use.
- Records show as plain text: {Interpunct} needs the Embed Links permission in the channel to show them as embeds.
```

#### `/arg` (src/commands/apdocs.ts:3)

- **Title:** Using commands
- **Summary:** How to give channels, roles, users, times and other values to commands.

```dg
Commands take values after their name, separated by spaces, in the order the command's usage shows. When you use a slash command, Discord asks for each value separately; the pages below matter most for text commands.

{LinkSummary|/arg/channel}
{LinkSummary|/arg/role}
{LinkSummary|/arg/user}
{LinkSummary|/arg/emoji}
{LinkSummary|/arg/message}
{LinkSummary|/arg/duration}
{LinkSummary|/arg/number}
{LinkSummary|/arg/enum}
{LinkSummary|/arg/word}
{LinkSummary|/arg/backtick}

When a value is missing or wrong, {Interpunct} replies with the command's usage, what went wrong, and links to the command's page and to the page about the error.
```

#### `/arg/channel`

- **Title:** Channels
- **Summary:** Give a channel by mentioning it or by its ID.

```dg
Type # and pick the channel, or paste its ID (right-click the channel → Copy Channel ID; needs Developer Mode in Discord's Advanced settings). Typing the channel's name without # doesn't work. The channel must be on this server, and threads aren't allowed.

{Heading|Examples}
{ExampleUserMessage|slowmode set {Channel|general} 10s}
{ExampleUserMessage|slowmode set 674791207544684577 10s}

{Heading|Errors}
{LinkSummary|/arg/channel/not-found}
{LinkSummary|/arg/channel/thread-not-allowed}
```

Error overviews:

- `/arg/channel/not-found`: "I need a channel here. Type # and pick the channel, or use its ID." Detail: "The channel must be on this server. I can't find channels by name."
- `/arg/channel/thread-not-allowed`: "This needs a channel, not a thread. Pick the channel the thread is in." Detail: "".

#### `/arg/role`

- **Title:** Roles
- **Summary:** Give a role by mentioning it, by its name, or by its ID.

```dg
Mention the role, type its name, or paste its ID. A name doesn't depend on case and may start with @. If no role has exactly that name, {Interpunct} looks for a role with a similar name.

The role is always the last value in a command: everything after the other values is read as the role.

{Heading|Examples}
{ExampleUserMessage|members {Atmention|Moderators}}
{ExampleUserMessage|members moderators}
{ExampleUserMessage|members mod}

{Heading|Errors}
{LinkSummary|/arg/role/not-found}
{LinkSummary|/arg/role/multiple-found}
```

Error overviews:

- `/arg/role/not-found`: "I can't find that role. Mention it, type its exact name, or use its ID."
- `/arg/role/multiple-found`: "More than one role matches that. Mention the role or use its ID." (Shown for both exact and similar names; the reply's first line already lists the matching roles.)
- `/arg/role/multiple-found-fuzzy`: delete (never shown, see audit) or keep as an alias of multiple-found.

#### `/arg/user`

- **Title:** Users
- **Summary:** Give a user by mentioning them or by their ID.

```dg
Type @ and pick the user, or paste their user ID. Typing a username without @ doesn't work.

{Heading|Examples}
{ExampleUserMessage|autodelete add 10s user {Atmention|Mee6}}

{Heading|Errors}
{LinkSummary|/arg/user/not-found}
```

- `/arg/user/not-found`: "I need a user here. Type @ and pick them, or use their user ID."

#### `/arg/emoji`

- **Title:** Emojis
- **Summary:** Give one of this server's custom emojis.

```dg
Pick the emoji from the emoji menu, or paste its ID. It has to be a custom emoji from this server; Discord's built-in emojis and emojis from other servers don't work.

To get an emoji's ID, send it with a backslash in front, like {Code|\\:pog:}. Discord shows text like {Code|<:pog:443555771972845568>}; the number is the ID.

{Heading|Examples}
{ExampleUserMessage|emoji inspect {Emoji|sub10}}

{Heading|Errors}
{LinkSummary|/arg/emoji/not-found}
```

- `/arg/emoji/not-found`: "I need a custom emoji from this server here. Pick it from the emoji menu or use its ID."

#### `/arg/message`

- **Title:** Message links
- **Summary:** Give a message by its link.

```dg
Right-click (or tap and hold) the message and pick Copy Message Link, then paste the link. The message must be on this server, in a channel {Interpunct} can see and read the history of.

{Heading|Errors}
{LinkSummary|/arg/message/not-found}
{LinkSummary|/arg/message/different-server}
```

- `/arg/message/not-found`: "I need a link to a message here. Right-click the message, pick Copy Message Link, and paste it."
- `/arg/message/different-server`: "That message is on another server. Link a message from this server." Detail: "Message links don't work in DMs either."

#### `/arg/duration`

- **Title:** Times
- **Summary:** Give a length of time, like 10s, 5m or 1h 30m.

```dg
Write a number followed by a unit, like {Code|10s}, {Code|5 minutes} or {Code|1.5h}. Combine several, with or without commas: {Code|1h 30m}, {Code|2 days, 3 hours}.

{Heading|Examples}
{ExampleUserMessage|remindme 10 minutes take the cake out}
{ExampleUserMessage|remindme 1d 12h renew the server boost}
{ExampleUserMessage|slowmode set {Channel|general} 30s}

{Heading|Units}
{LinkSummary|/arg/duration/units}

{Heading|Errors}
{LinkSummary|/arg/duration/not-found}
{LinkSummary|/arg/duration/bad-unit}
{LinkSummary|/arg/duration/in-the-past}
```

- `/arg/duration/not-found`: "I need a length of time here, like 10s, 5m or 1h."
- `/arg/duration/bad-unit`: "I don't know that unit. Use s, m, h, d, w, mo or y, like 10m." Detail: `{LinkSummary|/arg/duration/units}`
- `/arg/duration/in-the-past`: "That time is negative. Use a positive length of time, like 10m."

#### `/arg/duration/units`

- **Title:** Time units
- **Summary:** The units you can use in a length of time.

```dg
Units don't depend on case. Each line lists every spelling that works.

- Milliseconds: ms, milisecond, miliseconds
- Seconds: s, sec, second, seconds
- Minutes: m, min, minute, minutes
- Hours: h, hr, hour, hours
- Days: d, day, days
- Weeks: w, week, weeks
- Months (30.44 days): mo, month, months
- Years (365.24 days): y, yr, year, years
```

(Lists today's text-command spellings exactly, including the misspelled "milisecond"; see audit.)

#### `/arg/number`

- **Title:** Numbers
- **Summary:** Give a number, like 25.

```dg
Write the number with digits, like {Code|25}. Each command says which numbers it accepts.

{Heading|Examples}
{ExampleUserMessage|purge 25}

{Heading|Errors}
{LinkSummary|/arg/number/not-found}
```

- `/arg/number/not-found`: "I need a number here, written with digits, like 25."

#### `/arg/enum`

- **Title:** Choices
- **Summary:** Pick one of a command's listed options.

```dg
Some values are one of a few words, like {Code|enable} or {Code|disable}. The command's usage lists them. Case doesn't matter.

{Heading|Examples}
{ExampleUserMessage|fun disable}

{Heading|Errors}
{LinkSummary|/arg/enum/not-found}
```

- `/arg/enum/not-found`: "Pick one of the options listed above." (The line above it is "Expected a | b, got x", argumentparser.ts:268-292.)

#### `/arg/word`

- **Title:** Words
- **Summary:** Give a single word with no spaces.

```dg
Some values are one word: everything up to the next space.

{Heading|Errors}
{LinkSummary|/arg/word/not-found}
```

- `/arg/word/not-found`: "I need a word here."

#### `/arg/backtick`

- **Title:** Names with spaces
- **Summary:** Put a name that has spaces between backticks, like `gold pot`.

```dg
When a command needs a name that can have spaces, put the name between backticks ({Code|`}). Without backticks, the name is the first word.

A name in backticks can't contain these characters: * _ ` ~ \ < > [ ' ( ) : and can't contain the words "everyone" or "here" (even inside a word, like "where").

{Heading|Examples}
{ExampleUserMessage|quickrank add named `gold pot` {Atmention|Gold Pot}}

{Heading|Errors}
{LinkSummary|/arg/backtick/not-found}
{LinkSummary|/arg/backtick/unsafe}
```

- `/arg/backtick/not-found`: "I need a name here. If it has spaces, put it between backticks, like \`gold pot\`."
- `/arg/backtick/unsafe`: "That name has a character I can't use. Remove any * _ \` ~ \\ < > [ ' ( ) : and the words everyone and here, then try again."

### Commands

#### `help` · `/help` — `/help/help/help`

- **Summary:** Show help for a command or topic, or the list of topics. (keep)
- **Description (rest):** `Give a command name, like {Code|purge} or {Code|ticket welcome}, or a topic, like {Code|autodelete}. With nothing, it shows the list of topics.`
- **Usage:** `help {Optional|command or topic}`
- **Arguments:** `command` — A command or topic, like purge or ticket welcome (leave empty for the list)
- **Examples:** `help purge` → the purge page, ending "**Full Help**: <https://interpunct.info/help/channels/purge?syntax=text>" (from tests/scenarios/help.test.ts:45 snapshot; code help.ts:348-357). `help nonsense` → "That help page could not be found. To see every topic, use `ip!help`." (from code: help.ts:319-323; reply not recorded, add to src/docs/examples.ts).
- **Common problems:** "That help page could not be found" → type the command without the prefix or slash, in lowercase: `help purge`, not `help /purge` or `help Purge`.
- **Audit:** slash option description "Command/page to get help for" uses "page" and a slash; replace. Lookup (help.ts:338-345) tries the text as a docs path, then `/help/<words>` (case-sensitive), then a command name (lowercased); `help /purge`, `help ip!purge` and `help Ticket` (a topic in caps) all fail, which the docs should say or the code should fix. No examples. Docs path `/help/help/help` is odd but keep.

#### `about` (text only) — `/help/about`

- **Summary:** Show who runs inter·punct, the invite link and the support server.
- **Description (rest):** ""
- **Usage:** `about`
- **Arguments:** none
- **Examples:** `about` → the /about page as a message, ending "> Full Page: <https://interpunct.info/about>" (from tests/scenarios/**snapshots**/misc.test.ts.snap:3).
- **Audit:** summary "displays information about the bot" is lowercase, not a verb phrase with a result. The page it shows says "created by pfg#4865" (Discord removed discriminators), "does a few things", lowercase headings. No slash form although it's a natural `/about`.

#### `invite` (text only) — `/help/invite`

- **Summary:** Get the link to add inter·punct to a server.
- **Description (rest):** ""
- **Usage:** `invite`
- **Arguments:** none
- **Examples:** `invite` → "Invite: <https://interpunct.info/invite>" (from tests/scenarios/misc.test.ts:95).
- **Audit:** summary "displays the invite link" lowercase. No slash form.

#### `test` · `/test` — `/help/test/test`

- **Summary:** Check that inter·punct is online and can reply.
- **Description (rest):** `Works in DMs too.`
- **Usage:** `test`
- **Arguments:** none
- **Examples:** `test` → "it works! This is the default webpage for this web server." (from tests/scenarios/misc.test.ts:184; slash form tests/scenarios/slash-commands.test.ts:116).
- **Audit:** "Test the bot" doesn't say what you get. The reply is a joke on a web server's default page; fine for a test, but "online" is what users want to know. Docs path is under `/help/test/`, next to debug commands; consider moving it to a meta/misc category.

#### `/diagnose` (slash only, libfancy) — no docs page (src/fancy/user/commands/diagnose.ts)

- **Summary:** Show this server's ID and where to get help with inter·punct's setup.
- **Description (rest):** `The reply is visible to everyone in the channel. If the server has autodelete rules or tickets, it points to where to get help with them. Anyone can use it.`
- **Usage:** `diagnose`
- **Arguments:** none
- **Examples:** `/diagnose` → "Diagnostics:\nServer ID: `…` (shard id 0)\n\nSupport server:\nIf you need help with the bot, you can ask on the support server: <https://discord.gg/HVWCeXc>" (from tests/scenarios/slash-commands.test.ts:778-801).
- **Audit:** "Try to diagnose issues in interpunct setup" overpromises: it checks nothing; it prints the server ID and shard, "Diagnostics for autodelete are not implemented yet" (diagnose.ts:47), and a hard-coded `/ticket diagnose` mention with a fixed command ID (diagnose.ts:55) that is wrong on any other bot instance. "interpunct" instead of inter·punct. Support link is discord.gg/HVWCeXc, not interpunct.info/support used everywhere else. Not on any docs page or in /help. Outside a server it replies "guild null" (diagnose.ts:31).

#### Apps → `interpunct` (message context menu; listed as `/interpunct`) — no command page (src/messageActions.ts, SlashCommandManager.ts:1403-1409)

- **Summary (for lists/docs only):** Right-click a message for inter·punct's actions on it: Edit and View source.
- **Description (rest):** `Right-click (or tap and hold) a message, then Apps → interpunct. {Interpunct} answers privately with a button for each action you can use on that message: Edit (its own messages, if you have Manage Messages in the channel) and View source (any message).`
- **Usage:** none (context menu)
- **Arguments:** none
- **Examples:** on a message with no actions → "There's nothing I can do with this message." (from code: messageActions.ts:71-74); otherwise "What do you want to do with <message link>?" with buttons (messageActions.ts:97-100). Not recorded in tests here; add one.
- **Audit:** it isn't a slash command: Discord requires an empty description for message commands, so the empty description is correct. The docs dump lists it as `/interpunct:`, so any generated list of slash commands must skip message commands. Its only doc is one line on the fun page (docsdump:691); it should get its own short page (or a section in /help) since admins look for "Edit".

#### `emoji restrict` (text only) — `/help/emoji/restrict`

- **Summary:** Let only members with a role use one of this server's emojis.
- **Description (rest):** `Adds one role each time; run it again to add more. Members with any of the emoji's roles can use it. Undo with {Command|emoji unrestrict}.`
- **Usage:** `emoji restrict {Required|emoji} {Required|role}`
- **Arguments:** `emoji` — A custom emoji from this server; `role` — The role that can use the emoji (mention, name or ID)
- **Examples:** `emoji restrict :pog: @vip` → "Role @vip added to restrictions for :pog:. This emoji can now only be used by members with any of these roles:\n- @vip\n\n> If this was a mistake, reset the restrictions for this emoji with `ip!emoji unrestrict <id>`" (from tests/scenarios/settings.test.ts:405-417).
- **Common problems:** Only the first role was added → one role per command. "You need permission to Manage Emojis" → you and inter·punct both need Manage Expressions.
- **Audit:** usage says `{Role|role list}` and description "one of the specified roles", but it takes one role; with `@a @b` the role parser takes the first ID and silently ignores the rest (argumentparser.ts:566-568). Usage placeholder `{Required|{Emoji|emoji}}` renders broken in the usage line: "`ip!emoji inspect <`<:emoji:…>`>`" (tests/scenarios/settings.test.ts:495). Summary lowercase. Permission name: Discord calls it Manage Expressions; the router's error says "permisison to `Manage Emojis`" (typo + old name, settings.test.ts:486). The "If this was a mistake" hint runs `emoji unrestrict <id>`, which removes every role, not just the one added (messages.ts:291-293).

#### `emoji unrestrict` (text only) — `/help/emoji/unrestrict`

- **Summary:** Remove a role from an emoji's limit, or let everyone use the emoji again.
- **Description (rest):** `With a role, removes only that role. Without one, removes every limit and anyone can use the emoji. Role names must match exactly here; similar names don't work.`
- **Usage:** `emoji unrestrict {Required|emoji} {Optional|role}`
- **Arguments:** `emoji` — A custom emoji from this server; `role` — The role to remove (leave empty to let everyone use the emoji)
- **Examples:** `emoji unrestrict :pog: vip` → "Role @vip removed from restrictions for :pog:. This emoji can now only be used by members with any of these roles:\n- @mods\n\n> If this was a mistake, …" (from tests/scenarios/settings.test.ts:449-460). `emoji unrestrict :pog:` → "Removed all restrictions for :pog:. Anyone can now use this emoji." (settings.test.ts:462-466).
- **Audit:** usage marks the emoji `{Optional|…}`, but it's required: with nothing the reply is the _restrict_ usage message (emoji.ts:53, messages.ts:247). With no emoji ID found it says "Could not find emoji with the ID ." (empty ID, emoji.ts:66-69). Uses its own role parser (exact name only, emoji.ts:106-120) while restrict uses the shared one with similar-name matching; errors differ too. Removing the last role prints "can now only be used by members with any of these roles:" with an empty list, though everyone can now use it (messages.ts:300). Removing a role that wasn't on the list still says "removed". Summary lowercase.

#### `emoji inspect` (text only) — `/help/emoji/inspect`

- **Summary:** Show which roles can use an emoji, and its image link.
- **Description (rest):** `Anyone can use it.`
- **Usage:** `emoji inspect {Required|emoji}`
- **Arguments:** `emoji` — A custom emoji from this server
- **Examples:** `emoji inspect :pog:` → "**Emoji :pog:**:\nThis emoji can only be used by members with at least one of these roles:\n- @vip\n- @mods\n**Image**: https://cdn.discordapp.com/emojis/….png" (from tests/scenarios/settings.test.ts:440-447).
- **Audit:** "get information about an emoji" vague and lowercase. Broken usage rendering as above.

#### `log enable` / `log disable` / `log download` / `log reset` (text only) — `/help/log/{enable,disable,download,reset}`

What users should see: one page (/help/log above) and, for all four commands, the same reply: "Logging was removed from inter·punct because of changes to Discord's policies. I don't keep a log of your messages. If you need one, use another bot." The commands stay only as stubs so old habits get that answer; drop their individual pages from lists (or make each page one line: "Logging was removed. See {LinkDocs|/help/log}.").

- **Summary (each):** Say that message logging was removed.
- **Usage:** `log enable` etc.; **Arguments:** none.
- **Examples:** `log download` / `log enable` → "Logging has been removed from interpunctbot due to discord policy changes. Please disable logging on your server. If you need this functionality, please find a different bot that can provide it or ask me in the support server: <https://interpunct.info/support>" (tests/scenarios/misc.test.ts:140-145, 336-340). `log disable` → "Logs are already disabled." `log reset` → "Logging is not enabled on your server" (misc.test.ts:342-352).
- **Audit:** every command page still describes logging as working, with fake outputs ("Logs have been enabled.", a screenshot of "Log files:"; logging.ts:30-36, 58-63, 85-91, 113-120). Category summary "commands to manage a server message log (disabled by default)" is wrong. The removal message says "Please disable logging on your server" without saying how, and `log disable`/`log reset` answer differently from `enable`/`download` (they still check a stored flag that nothing else reads, logging.ts:70-77, 93-104). "interpunctbot" spelling.

#### `speedrun set` (text only) — `/help/speedrun/set`

- **Summary:** Choose the speedrun.com game and default category for the speedrun commands.
- **Description (rest):** `Replaces the game set before. Category names don't depend on case and the % is optional.`
- **Usage:** `speedrun set {Required|game link} {Required|category}`
- **Arguments:** `game link` — The game's speedrun.com page, like https://www.speedrun.com/celeste, or its short name; `category` — The category to show by default, like Any%
- **Examples:** `speedrun set https://www.speedrun.com/celeste any%` → "Default speedrun page updated to celeste: any% (ids: game-celeste, cat-any). Took N ms." (from tests/scenarios/speedrun.test.ts:183-195). `speedrun set https://www.speedrun.com/celeste 100%` → "The category `100%` is not in the game.\n\tValid categories: Any%, All Red Berries, Chapter 1" (speedrun.test.ts:218-229).
- **Common problems:** "No games found for the abbreviation …" → remove anything after the game's name in the link (a trailing / or ?…).
- **Audit:** usage placeholders `{Required|https://speedrun.com/game%}` and `Category%` are not nouns; the `%` means nothing to the parser (plain `word` + `words`, speedrun.ts:493); it's a hint that the category can end in %. Category matching appends % to both sides and compares case-insensitively (speedrun.ts:67-75), so % is optional. The game is "the last run of letters, digits and _ in the text" (speedrun.ts:144-147): `…/celeste/` fails with the generic usage error, `…/celeste?h=Any` looks up "Any". Success reply echoes what the user typed (not the real category name) plus internal IDs and timing. Summary "Set the speedrun game" doesn't mention the category. Permission: Manage Server or the bot manager role (manage_bot, slashforms.ts:74).

#### `speedrun disable` (text only) — `/help/speedrun/disable`

- **Summary:** Turn off the speedrun commands and forget the game.
- **Description (rest):** `Set a game again with {Command|speedrun set}.`
- **Usage:** `speedrun disable`
- **Arguments:** none
- **Examples:** `speedrun disable` → "Speedrun commands disabled." (from tests/scenarios/speedrun.test.ts:249-255). Afterwards `wr` → "Speedrun commands have not been set up on this server. …"
- **Audit:** summary lowercase. Replies "disabled" even when nothing was set.

#### `wr` (text only) — `/help/speedrun/wr`

- **Summary:** Show the world record in the server's speedrun game.
- **Description (rest):** `Shows the run in first place: time, runner, category and the runner's comment, linked to speedrun.com. Without a category, uses the server's default category.`
- **Usage:** `wr {Optional|category}`
- **Arguments:** `category` — A full-game category, like Any% (leave empty for the default category)
- **Examples:** `wr` → an embed titled "27m:05.500s" by "Fast", "[Any%](…)\ngg" (from tests/scenarios/speedrun.test.ts:262-290). `wr chapter 1` → "The category chapter 1 is not on the selected game. Valid categories are: Any%, All Red Berries." (speedrun.test.ts:302-308).
- **Audit:** "world record holder" — it shows the run, not just the holder. Usage `Category%` placeholder. No mention that the game must be set first.

#### `leaderboard` (text only) — `/help/speedrun/leaderboard`

- **Summary:** Show the run in a given place on the server's speedrun leaderboard.
- **Description (rest):** `Shows one run: time, runner, category and comment. Without a category, uses the server's default category.`
- **Usage:** `leaderboard {Required|place} {Optional|category}`
- **Arguments:** `place` — The place on the leaderboard, like 2 for second place; `category` — A full-game category, like Any% (leave empty for the default category)
- **Examples:** `leaderboard 2` → embed titled "1h:02m:03.250s" by "Slower" (from tests/scenarios/speedrun.test.ts:315-337). `leaderboard 5` → "No run found in 5th place." (speedrun.test.ts:338-344).
- **Common problems:** "This command requires a number" → write the place as digits, without # or "nd": `leaderboard 2`, not `leaderboard #2`.
- **Audit:** usage `{Optional|Position#}` is wrong: the place is required (missing → number error, speedrun.test.ts:345-354), and `#` is not syntax: `#2` fails the number parser (argumentparser.ts:325-339). `%` likewise means nothing. Description says it shows "the leaderboard"; it shows one run (speedrun.ts:290-312, "todo display top 5" at 387). For 0, negatives or decimals the reply names a command that doesn't exist: "such as `ip!speedrun leaderboard 26`" (messages.ts:486-488).

#### `pb` (text only) — `/help/speedrun/pb`

- **Summary:** Show a runner's best time in the server's speedrun game.
- **Description (rest):** `Give the runner's speedrun.com username (not their Discord name); case doesn't matter. Without a category, uses the server's default category.`
- **Usage:** `pb {Required|username} {Optional|category}`
- **Arguments:** `username` — The runner's speedrun.com username; `category` — A full-game category, like Any% (leave empty for the default category)
- **Examples:** `pb fast` → embed by "Fast" (from tests/scenarios/speedrun.test.ts:357-366). `pb nobody` → "No runs found for player nobody." (speedrun.test.ts:367-372).
- **Audit:** "Get the pb for a specific speedrun person" uses the jargon "pb" and doesn't say username means speedrun.com. Only the first runner of each run is compared (speedrun.ts:295-302), so co-op partners aren't found.

#### `speedrun rules` (text only) — `/help/speedrun/rules`

- **Summary:** Show a category's rules from speedrun.com.
- **Description (rest):** `Without a category, shows the rules of the server's default category.`
- **Usage:** `speedrun rules {Optional|category}`
- **Arguments:** `category` — A full-game category, like Any% (leave empty for the default category)
- **Examples:** `speedrun rules` → embed titled "Any%" with "Timing starts on file select." (from tests/scenarios/speedrun.test.ts:420-439).
- **Audit:** "Get the speedrun rules" vague; usage `Category%`.

#### Not documented for users (hidden/debug/removed)

- `success`, `error`, `warn` (src/commands/test.ts:24-67): debug replies ("success", "failure", "warning" with the matching emoji). Hide from docs; descriptions are jokes ("Error :(", "success may return failure…").
- `warn eventually` (test.ts:69-84): shows typing for 5 s, then "warning". Hide.
- `crash` (test.ts:86-104): throws, so the user sees the internal-error reply and an error report is filed (tests/scenarios/error-reports.test.ts:41-75). Hide, or make owner-only; its example output is outdated (real reply: "An internal error occured while running this command.\nFor help, ask on the support server with your error code `…`", misc.test.ts:227-232).
- `restart` (test.ts:106-124): bot owner only; writes a marker and exits the process. Hide; check it still makes sense behind the edge.
- `setautodeletelimit` (test.ts:126-150): bot owner only; sets another server's autodelete rule limit. Hide; usage `[guild_id] [new_limit]` is fine for owners.

### Hard to document (product issues)

- Role arguments consume everything after them and take the first ID found, so extra roles are silently dropped (argumentparser.ts:566-568, 638). `emoji restrict`'s "role list" usage invites exactly that mistake.
- Similar-name role matches report the exact-name error page: both paths use `/arg/role/multiple-found` (argumentparser.ts:588, 618), whose overview says "multiple roles with the exact same name"; the `-fuzzy` page (apdocs.ts:72) is never shown.
- The role, emoji and channel parsers take the first long number anywhere in the text (`[\S\s]*?([0-9]{14,})`, argumentparser.ts:173, 204, 232, 568), so stray text before the value is silently ignored.
- Users are only found if the bot has them cached (`client.users.resolve`, argumentparser.ts:210), so a correct ID can still give "not found".
- Text commands and `/remindme` accept different time units: the shared parser lacks secs/mins/hrs (argumentparser.ts:362-397) while libfancy's has them (fancylib.ts:450-460). "millisecond" spelled correctly isn't accepted anywhere; hidden joke units ll/cc/ii/qm exist. The units page lists wrong units ("[m]ilisecond", no weeks).
- A number with no unit ("remindme 10 take out the trash") gives "bad unit"; a negative gives "in the past", which is confusing for slowmode.
- Backtick names reject any text containing "everyone" or "here" ("where", "there") because they use the mention-escaping `safe` check (argumentparser.ts:484, messages.ts:60-67); the error's character list doesn't say so and contains a typo (`]"`).
- Message-link errors for an unreadable channel or message are raw strings with no docs page (argumentparser.ts:517-532); in DMs a message link reports "different server".
- Argument error replies stack four parts: usage line (with broken `{Emoji|…}` rendering), the overview, "More info: - X Arg: `ip!help /arg/x` — …", and two links (argumentparser.ts:673-689, NewRouter.ts:208-212). Error page titles are the bare path segment ("not-found", NewRouter.ts:206).
- Number values accept decimals, negatives, "1e3", "0x10", "Infinity" (argumentparser.ts:335); each command has to check its own range, so the /arg/number page can't state limits.
- Speedrun: the game link parser breaks on links with a trailing / or query string (speedrun.ts:144-147); `speedrun set` accepts level categories but the other commands only list full-game ones (speedrun.ts:140 vs 517); runs by guest runners (no speedrun.com account) likely crash, since `getPlayer` returns undefined (speedrun.ts:321, unverified); speedrun.com errors aren't caught and show as internal errors.
- Logging: old per-server log files are deleted only by `log disable`/`log reset` (logging.ts:45-50), never on leaving a server or automatically, though the privacy page promises server data is deleted. Whether any such files still exist in production is unknown.
- `/diagnose` is public, checks nothing, and hard-codes a command ID and a different support link (diagnose.ts:55, 59, 65).
- Most of this group has no slash form (`about`, `invite`, `emoji *`, `speedrun *`, `wr`, `pb`, `leaderboard`), so "slash first" docs describe text-only commands.
