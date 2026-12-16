// The logging topic page (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/log",
		title: (t) => t.logging.page.title,
		summary: (t) => t.logging.page.summary,
		short: (t) => t.logging.page.short,
	}),
];
