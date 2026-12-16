// The custom commands' help pages that aren't a command's.

import type { DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	{
		path: "/help/customcommands",
		panel: "replies",
		title: "Custom commands",
		summary:
			"Add your own commands that reply with a text or a random quote.",
		short: `{Title|Custom commands}

Saved replies are your own text commands, like {Code|rules} or {Code|faq}, that reply with a text you write. Quote lists are custom commands that reply with a random quote from a list on pastebin.com.

{Heading|Set it up}
1. Open {Command|command} and press {Bold|Add a reply}: give it a name, like rules, and its text, several lines if you like. Or save a good answer you already wrote: right-click it, then Apps → interpunct → Save as a saved reply.
2. Anyone can now use it as a text command: your server's prefix, then {Code|rules}. Saved replies have no slash form.
3. To answer someone with it, reply to their message with it (Discord's Reply, then {Code|rules}), or right-click their message, then Apps → interpunct → Answer with a saved reply. Either way the answer is a reply to their message, so they're notified.
4. To change or delete one, press {Bold|Edit} on it in {Command|command}.

{Heading|What members see}
{Interpunct} posts the text as you wrote it, as a reply to the message that typed the command. It doesn't ping anyone.

{Heading|Commands}
{CmdSummary|command}
{CmdSummary|lists list}
{LinkSummary|/help/customcommands/quotes}

{Heading|Common problems}
- "… is one of my own commands" → Pick a name that isn't one of {Interpunct}'s commands.
- "… takes nothing after its name" → Use the saved reply on its own. To answer someone, reply to their message with it.
- Mentions in the text are shown but don't ping anyone.
`,
	},
	{
		path: "/help/customcommands/quotes",
		title: "Quote lists",
		summary:
			"Make a command that replies with a random quote from a pastebin list.",
		short: `{Title|Quote lists}

A quote list is a custom command that replies with a random quote from a paste on pastebin.com, for example a list of motivational quotes.

{Heading|Set it up}
1. Create a paste on pastebin.com with one quote per paragraph (a blank line between quotes). To credit a quote, end it with " - " and the author: {Code|Mathematics is written for mathematicians. - Nicolaus Copernicus}. Example: {Link|https://pastebin.com/NFuKYjUN|pastebin.com/NFuKYjUN}
2. Open {Command|command}, press {Bold|Add a quote list}, and give it a name, like motivation, and the paste's link.
3. Use it as a text command: your server's prefix, then {Code|motivation}.

To point a list at another paste, rename it or delete it, press {Bold|Edit} on it in {Command|command} (an empty link deletes it).

{Heading|Using a quote list}
- {Code|motivation} — a random quote
- {Code|motivation 3} — quote number 3
- {Code|motivation halmos} — a random quote containing every word you give
- {Code|motivation single} — treat each line as its own quote, not each paragraph
- {Code|motivation quickread} — the quote is deleted after a second
{Interpunct} shows the quote, its author and its number (like 2/3). Edits to the paste show up the next time the command is used.

{Heading|Commands}
{CmdSummary|command}
{CmdSummary|lists list}
`,
	},
];
