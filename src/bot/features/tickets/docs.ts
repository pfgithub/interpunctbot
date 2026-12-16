// The ticket guide pages: the topic page and the step-by-step setup.

import type { DocsPage } from "../../framework";

/** The step-by-step setup page. */
export const SETUP_PAGE = "/help/ticket/setup";

export const docsPages: DocsPage[] = [
	{
		path: SETUP_PAGE,
		title: (t) => t.tickets.docs.setup.title,
		summary: (t) => t.tickets.docs.setup.summary,
		short: (t) => t.tickets.docs.setup.short,
	},
	{
		path: "/help/ticket",
		panel: "tickets",
		title: (t) => t.tickets.docs.main.title,
		summary: (t) => t.tickets.docs.main.summary,
		short: (t) => t.tickets.docs.main.short,
	},
];
