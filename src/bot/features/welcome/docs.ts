// /help/messages: the guide page for the welcome and goodbye messages.

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/messages",
		panel: "welcome",
		title: (t) => t.welcome.guide.title,
		summary: (t) => t.welcome.guide.summary,
		short: (t) => t.welcome.guide.short,
	}),
];
