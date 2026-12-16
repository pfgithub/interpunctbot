// The emoji topic page (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/emoji",
		title: (t) => t.emoji.page.title,
		summary: (t) => t.emoji.page.summary,
		short: (t) => t.emoji.page.short,
	}),
];
