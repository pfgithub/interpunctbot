# Docs style guide

How to write inter·punct's docs: command summaries and descriptions, argument descriptions, examples, guide pages and error pages. The same text shows in Discord (`/help`, `ip!help`, slash command descriptions, error replies) and on interpunct.info, so write it once, for both.

## Audience

Server admins setting a feature up, and members using it. Not developers: no "guild", "enum", "arg", "string", "shard", "DB", "interaction", "custom_id". Assume they know Discord (roles, channels, permissions, Copy Message Link) and nothing about the bot.

## Voice

- Second person, present tense, active voice: "inter·punct deletes the message", not "the message will be deleted".
- The bot is "inter·punct" (`{Interpunct}` in docs text), never "I", "me" or "my", in docs, in its own replies and in error pages: "inter·punct needs the Manage Roles permission to do that." Where the subject is clear, leave the bot out: "Couldn't post in #general."
- Plain words, short sentences. Say what happens, not how clever it is. No "simply", "just", "easily", "stuff", jokes or in-jokes.
- In regular use, nobody sees a joke. Jokes live only in the hidden text-only joke commands (`fun/jokes.ts`, `eval`): not slash commands, and not on the front page of the help menu. Every game, setting, error and help string is plain.
- Discord's names, spelled as Discord's settings spell them: Manage Messages, Manage Server, Server Settings → Roles, Copy Message Link, slowmode, DMs.
- "Turn on / turn off" in prose; "enable"/"disable" only as a command or option value.
- US spelling (the commands are `color`, `ticket category`).
- One name for one thing, every time: `{Interpunct}` (not "the bot" in the same text); "overwrite" for a channel or category's per-role permission setting (not "permission override").

## Sentences and steps

Taken from ASD-STE100 Simplified Technical English where it helps clarity (owner, 2026-12-11). The goal is clear text, not compliance: Discord's own words stay, and there is no restricted dictionary.

- One instruction per sentence. A procedure is numbered steps.
- Put a requirement or warning before the step it applies to, not after.
- A sentence that lists cases (rule kinds, the slash form and the text form, who does what) becomes a bulleted list. Keep a sentence to about 25 words.
- Common problems: one error per line, as `"the error text" → what to do`, the fix in the imperative ("Turn off View Channel for @everyone on the category."). Say exactly what to turn on or off.
- Leave alone what is already short: one-line error replies and lists of links don't need rewriting.
- When simplifying, check the code: a simpler sentence must still be true (for example, "doesn't allow View Channel" is not the same as "turn off View Channel" when a neutral setting is also accepted).

## Slash first

- Write about the command, not one of its forms. `{Command|purge}` renders as `/purge` or `ip!purge` (with the server's prefix) depending on how help was asked for, so never write `/purge` or `ip!purge` literally in docs.
- Where the text form differs (other arguments, other permissions, only one form exists), say so in one sentence on the command page. Text-only commands are labelled automatically; don't add "(text command only)".

## Summary (one line)

The first sentence of the description. It becomes the slash command's description in Discord's command picker (Discord's limit: 100 characters) and the line next to the command in every list.

- At most 100 characters, ending with a period.
- Plain text: no markup, links, mentions or emoji, because Discord shows slash descriptions as plain text.
- Starts with a verb, says what the user gets: "Delete the last messages in this channel." Not "Purge command", "Bot help", "depricated", "calculator".
- Doesn't repeat the command name or say "This command…".

## Description

After the summary, the command page answers, in this order, only what applies:

1. **What it does**, in a sentence or two more: limits, defaults, what changes for members.
2. **Who can use it**: generated from the command's permissions ("You need Manage Messages in the channel."); write it out only when there's more to it (a role that also works, a check on the target).
3. **Arguments**: in the argument descriptions, not the prose.
4. **Examples**: 1–3.
5. **Common problems**: what goes wrong and how to fix it, one item each: `problem: fix`, or the bot's message in quotes then the fix (`"message" → fix`). The website shows the problem on its own line above the fix (`src/bot/site/problems.ts`). "Nothing happens: inter·punct needs Manage Messages in that channel." Goes in `extendedDescription`.

## Arguments

Each argument description is at most 100 characters, plain text, no trailing period, and says what to give plus any format, limits or default:

- "How many messages to delete, from 1 to 100"
- "How long after a message is sent to delete it, like 10s, 5m or 1h"
- "The role to give (leave empty to remove the setting)"

Usage placeholders are short lowercase nouns: `{Required|message count}`, `{Optional|role}`, not `{Required|Time eg 15min}` or `{Required|@Who to ping}`.

## Examples

- 1–3 per command, the common case first. Each is a realistic input and what the user sees.
- Every command has an example flow (`demo/flows/examples/`, with the command in `command`): the tests play it against the real bot, so the reply is never wrong. The website shows each step as the member took it (the chat box with what they typed, the mouse on the button they press, a select open on what they choose, the form filled in: `demo/ui/frames.ts`), then the channel as it ends. Each step is a picture, so `steps` hold only what the example teaches: the owner's set-up goes in `world.setup`, which isn't drawn, and `description` says what it set up. Which examples a page shows is chosen by hand in `src/bot/site/shown-examples.ts`, for each command's page and each topic page: one that shows what a reader comes for, not an error they'd only hit by mistake. The site's checks fail on an example no page shows.
- A command with a slash and a text form has examples of each, written separately, each with its `form` (`"slash"` or `"text"`): the website shows the ones of the form its reader chose.
- Use example names that read naturally: `#general`, `@Moderators`, `@Mee6`, `10m`. No real user IDs, no invented statistics.
- The website build fails when a command has no example, or a command with two forms has none in one of them (`src/bot/site/example-check.ts`). A command that really can't have one says why in `docs.noExamples`; a panel can, as its steps are what a screenshot shows best.
- Removed-command notices and owner or debug commands set `docs.hidden`: they stay out of the website and its lists, and `help` still shows them in Discord. Nothing public may link to a hidden page. A page that was on the website before it was hidden keeps its URL working: add a redirect to the nearest public page in `website/redirects.json` (the link checker requires one for every hidden page).

## Guide and category pages

- A guide or topic page's text is what `/help` shows in Discord, and the website shows it as a web page (with the rest, `more`, under it). The website never draws a topic as a Discord message, and its pages don't link to themselves (`pageProblems` in `src/bot/site/pages.ts` fails the build).
- A category page (`/help/ticket`, `/help/autodelete`) starts with what the feature is for in one or two sentences, then **how to set it up** as numbered steps with the commands in order, then the command list (`{CmdSummary|…}`), then common problems.
- A page links to the commands it mentions (`{Command|…}`) and to related pages (`{LinkDocs|…}`). Bare interpunct.info URLs only for the invite and support links.
- Say what it looks like for members, not only for admins.

## Error pages

The overview is what the bot replies with, so it reads as a reply: one or two sentences, what went wrong and how to fix it, naming the bot as inter·punct, never "I". The detail (website only) can say more. "inter·punct can't give that role: it isn't below inter·punct's highest role." Not "Error: role hierarchy".

## Markup

Docs are Discord markdown (`## ` and `### ` headings, `**bold**`, backticks, `- ` lists, `> ` quotes, `[text](url)` links) with helper calls for what differs between Discord and the website (`src/bot/framework/docs/helpers.ts`; the website's in `src/bot/site/markup.ts`): `{Command|…}`, `{Slash|…}`, `{CmdSummary|…}`, `{LinkDocs|…}`, `{LinkSummary|…}`, `{Interpunct}`, `{Required|…}`/`{Optional|…}`, `{Mention|#channel}`/`{Mention|@role}`, `{Emoji|…}`, `{Example|…}` (what a member types). A `{` that doesn't start a helper's name is text. A command's `examples` are what a member types; what the bot answers is shown by an example flow (`demo/flows/examples/`, recorded on the bot), never written by hand. Don't use `{Screenshot|…}` for something an example can show.

## Before and after

`/ticket autoclose` before:

> **Summary:** automatically close a ticket if no one has sent anything it after the specified period. do {Command|ticket autoclose 0s} to unset.
> **Usage:** `ticket autoclose {Required|Time eg 15min}`
> **Argument:** How long until the ticket is auto closed. Eg: 15 min. Use 0s to disable.

After:

> **Summary:** Close new tickets that nobody has written in after a set time.
> **Description:** A ticket where someone has sent a message is never closed automatically. To turn this off, set the time to 0s.
> **Usage:** `ticket autoclose {Required|time}`
> **Argument:** How long a ticket can stay empty before it's closed, like 15m (0s turns it off)
> **Example:** `ticket autoclose 15m` → "Success! Tickets will be automatically closed if no one has said anything after the time period." (the real reply)

What changed: the summary fits Discord's 100 characters and has no markup; "how to turn it off" moved out of the summary; the placeholder is a noun; the argument says the format and the off value; the example shows the reply.
