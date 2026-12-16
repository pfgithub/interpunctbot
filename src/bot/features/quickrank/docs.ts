// Quickrank's guide pages and error pages.

import type { DocsPage } from "../../framework";

const mainPath = "/help/quickrank";

export const docsPages: DocsPage[] = [
	{
		path: mainPath,
		panel: "quickrank",
		title: (t) => t.quickrank.docs.main.title,
		summary: (t) => t.quickrank.docs.main.summary,
		short: (t) => t.quickrank.docs.main.short,
	},
	{
		path: "/help/quickrank/setup",
		title: (t) => t.quickrank.docs.setup.title,
		summary: (t) => t.quickrank.docs.setup.summary,
		short: (t) => t.quickrank.docs.setup.short,
	},
	{
		path: "/errors/quickrank",
		title: (t) => t.quickrank.docs.errors.title,
		summary: (t) => t.quickrank.docs.errors.summary,
		short: (t) => t.quickrank.docs.errors.short,
	},
	{
		path: "/errors/quickrank/invalid-role",
		error: {
			overview: (t) => t.quickrank.docs.invalidRole.overview,
			detail: (t) => t.quickrank.docs.invalidRole.detail,
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/invalid-member",
		error: {
			overview: (t) => t.quickrank.docs.invalidMember.overview,
			detail: (t) => t.quickrank.docs.invalidMember.detail,
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/invalid-sub-time",
		error: {
			overview: (t) => t.quickrank.docs.invalidSubTime.overview,
			detail: (t) => t.quickrank.docs.invalidSubTime.detail,
			mainPath,
		},
	},
	{
		path: "/errors/quickrank/deleted-role",
		error: {
			overview: (t) => t.quickrank.docs.deletedRole.overview,
			detail: (t) => t.quickrank.docs.deletedRole.detail,
			mainPath,
		},
	},
];
