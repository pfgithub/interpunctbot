// Autodelete's guide: the panel (panel.ts) does everything, so the guide is the one page.

import type { DocsPage } from "../../framework";
import { DEFAULT_RULE_LIMIT } from "./storage";

export const docsPages: DocsPage[] = [
	{
		path: "/help/autodelete",
		panel: "autodelete",
		title: (t) => t.autodelete.guide.title,
		summary: (t) => t.autodelete.guide.summary,
		short: (t) => t.autodelete.guide.short(DEFAULT_RULE_LIMIT),
		more: (t) => t.autodelete.guide.more,
	},
];
