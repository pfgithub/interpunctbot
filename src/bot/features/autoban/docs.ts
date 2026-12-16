// The autoban guide, /help/autoban (in docs markup).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/autoban",
		panel: "autoban",
		title: (t) => t.autoban.guide.title,
		summary: (t) => t.autoban.guide.summary,
		short: (t) => t.autoban.guide.short,
	}),
];
