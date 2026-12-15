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
3. To answer someone with it, right-click their message, then Apps → interpunct → Answer with a saved reply: the answer is a reply to their message, so they're notified.
4. To change or delete one, press {Bold|Edit} on it in {Command|command}.

{Heading|Commands}
{CmdSummary|command}
{CmdSummary|lists list}
{LinkSummary|/help/customcommands/quotes}

{Heading|Common problems}
- "That command is already built into interpunct bot" → Pick a name that isn't one of {Interpunct}'s commands.
- "No args." → Use the custom command on its own, with nothing after its name.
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
2. Add it: {Command|lists add motivation https://pastebin.com/NFuKYjUN}
3. Use it as a text command: your server's prefix, then {Code|motivation}.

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
`,
	},
];
