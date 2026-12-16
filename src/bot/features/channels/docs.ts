// The channels topic page (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/channels",
		title: (t) => t.channels.page.title,
		summary: (t) => t.channels.page.summary,
		short: (t) => t.channels.page.short,
	}),
];
