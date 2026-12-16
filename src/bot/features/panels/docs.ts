// The buttons guide page, /help/buttons (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/buttons",
		panel: "rolebuttons",
		title: (t) => t.panels.page.title,
		summary: (t) => t.panels.page.summary,
		short: (t) => t.panels.page.short,
	}),
];
