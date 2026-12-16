// The emoji feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, md } from "../../framework/i18n";
import type { Text } from "../../framework/markup";

/** "a or b", "a, b, or c": markdown with mentions in it. */
function orList(items: readonly Text[]): Text {
	if (items.length <= 2)
		return items.reduce((list, item) => md`${list} or ${item}`);
	return items.reduce((list, item, i) =>
		i === items.length - 1 ? md`${list}, or ${item}` : md`${list}, ${item}`,
	);
}

export const en = defineCatalog({
	/** /emoji's page */
	panel: {
		/** the heading: the emoji and its name in code style */
		heading: (emoji: Text, name: Text) => md`## ${emoji} ${name}`,
		/** who can use it, with the roles as mentions */
		onlyRoles: (roles: readonly Text[]) =>
			md`Only members with ${orList(roles)} can use it.`,
		// prettier-ignore
		everyone: md`Everyone can use it.`,
		rolesPlaceholder: "Roles that can use it",
		letEveryone: "Let everyone use it",
		picture: "Picture",
		// prettier-ignore
		botNeedsPermission: md`-# ⚠️ I need **Manage Expressions** to change who can use it. A server admin can give it to my role in Server Settings → Roles.`,
		// prettier-ignore
		howRolesWork: md`-# Members with any of the roles can use it, in messages and reactions. Nobody chosen: everyone can.`,
		// prettier-ignore
		whoSets: md`-# Who can use it is set by members with **Manage Expressions**.`,
		/** the audit log reason's "what was done" */
		changed: "Changed",
	},
	/** /emoji's docs */
	command: {
		description:
			"See who can use one of this server's emojis, and choose the roles that can.",
		extendedDescription:
			"Anyone can see who can use an emoji. With Manage Expressions, a role menu chooses the roles that can use it, all at once; with none chosen, everyone can. {Interpunct} needs Manage Expressions too.\n\n{Heading|Common problems}\n- \"I need a custom emoji from this server here\" → Pick one of this server's own emojis. Emojis from other servers and Discord's built-in emojis can't be limited.\n- No role menu → You need Manage Expressions to change who can use an emoji.",
		examples: ["emoji :pog:"],
		args: { emoji: "One of this server's custom emojis" },
	},
	/** what the old emoji restrict / unrestrict / inspect answer */
	inOnePlace: {
		// prettier-ignore
		what: md`Who can use an emoji is`,
		// prettier-ignore
		after: md` with the emoji shows its roles, and a role menu there changes them.`,
	},
	/** the emoji topic page (docs markup) */
	page: {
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
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		emoji: typeof en;
	}
}
