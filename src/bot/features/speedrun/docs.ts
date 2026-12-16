// The speedrun topic page (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/speedrun",
		panel: "speedrun",
		title: (t) => t.speedrun.page.title,
		summary: (t) => t.speedrun.page.summary,
		short: (t) => t.speedrun.page.short,
	}),
];
