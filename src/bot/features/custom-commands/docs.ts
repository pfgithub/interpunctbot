// The custom commands' help pages that aren't a command's.

import type { DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	{
		path: "/help/customcommands",
		panel: "replies",
		title: (t) => t.customCommands.pages.customCommands.title,
		summary: (t) => t.customCommands.pages.customCommands.summary,
		short: (t) => t.customCommands.pages.customCommands.short,
	},
	{
		path: "/help/customcommands/quotes",
		title: (t) => t.customCommands.pages.quotes.title,
		summary: (t) => t.customCommands.pages.quotes.summary,
		short: (t) => t.customCommands.pages.quotes.short,
	},
];
