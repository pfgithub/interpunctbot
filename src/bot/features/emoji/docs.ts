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
2. Add a role to the emoji with {Command|emoji restrict}. Run it again to add another role: members with any of the roles can use the emoji.
3. Check which roles can use it with {Command|emoji inspect}.
4. To remove one role, or every limit, use {Command|emoji unrestrict}.

{CmdSummary|emoji restrict}
{CmdSummary|emoji unrestrict}
{CmdSummary|emoji inspect}

{Heading|Common problems}
- "I need a custom emoji from this server here" → Pick a custom emoji from this server. Emojis from other servers and Discord's built-in emojis can't be limited.
- Only the first role was added: {Command|emoji restrict} adds one role each time. Run it once per role.
- "More than one role matches that" → Mention the role instead of typing its name.`,
	}),
];
