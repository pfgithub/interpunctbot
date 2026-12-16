// The fun feature's docs pages that aren't a command's: the fun overview and the cube
// tutorial behind the cube command, in docs markup (DG).

import type { DocsPage } from "../../framework";

export const docsPages: DocsPage[] = [
	{
		path: "/help/fun",
		title: (t) => t.fun.pages.fun.title,
		summary: (t) => t.fun.pages.fun.summary,
		short: (t) => t.fun.pages.fun.short,
	},
	{
		path: "/help/tutorial",
		title: (t) => t.fun.pages.tutorials.title,
		summary: (t) => t.fun.pages.tutorials.summary,
		short: (t) => t.fun.pages.tutorials.short,
	},

	{
		path: "/help/tutorial/cube",
		title: (t) => t.fun.pages.cube.title,
		summary: (t) => t.fun.pages.cube.summary,
		short: (t) => t.fun.pages.cube.short,
	},
];
