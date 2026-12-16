// The games' guide page, /help/games (in docs markup, DG).

import { docsPage, type DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	docsPage({
		path: "/help/games",
		title: (t) => t.games.guide.title,
		summary: (t) => t.games.guide.summary,
		short: (t) => t.games.guide.short,
		more: (t) => t.games.guide.more,
	}),
];
