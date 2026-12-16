// The settings' help page: what /settings shows and its General page.

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/configuration",
		title: (t) => t.settings.page.title,
		summary: (t) => t.settings.page.summary,
		panel: "general",
		short: (t) => t.settings.page.short,
	}),
];
