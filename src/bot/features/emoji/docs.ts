// The emoji topic page (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/emoji",
		title: "Emoji",
		summary:
			"Limit one of your server's emojis to members with certain roles.",
		short: `{Title|Emoji}
{Interpunct} can limit a custom emoji from your server so only members with certain roles can use it. Members without one of those roles can't use the emoji.

{Heading|Set it up}
1. Give {Interpunct} the Manage Expressions permission (Server Settings → Roles).
2. Use {Command|emoji} with the emoji. It shows who can use it.
3. In the role menu, choose every role that can use it. Members with any of them can.
4. To let everyone use it again, press {Bold|Let everyone use it}.

{CmdSummary|emoji}

{Heading|Common problems}
- "I need a custom emoji from this server here" → Pick a custom emoji from this server. Emojis from other servers and Discord's built-in emojis can't be limited.
- No role menu → You need Manage Expressions to change who can use an emoji.`,
	}),
];
