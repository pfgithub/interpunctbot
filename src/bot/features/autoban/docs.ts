// The autoban guide, /help/autoban (in docs markup).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/autoban",
		panel: "autoban",
		title: "Autoban",
		summary:
			"Ban members whose names contain certain words, when they join",
		short: `{Title|Autoban}
When someone joins, {Interpunct} checks their name (their server nickname or display name, else their username). If it contains one of the autoban words (upper or lower case doesn't matter), {Interpunct} bans them.

{Interpunct} needs the Ban Members permission, and its highest role must be above the member's roles. The list says when {Interpunct} doesn't have the permission.

{Emoji|warning} A short word matches many names: "bot" also bans "Abbott". Check the server's audit log to see who was banned.

{CmdSummary|autoban}`,
	}),
];
