// What each docs page is, read from the built bot (pages-preload.cjs), for tests
// that go through every page: the website's help panels (tests/scenarios/help-site.test.ts)
// and the help drift check (tests/gen-docs/help-drift.test.ts).

import { genDocs } from "./run";

type DocsPageInfo = {
	path: string;
	/** not on the website */
	hidden: boolean;
	/** an error page (what argument errors link to) */
	error: boolean;
	/** the command whose page it is */
	command?: string;
	/** it has a website-only rest */
	more: boolean;
	/** the settings area it's about */
	panel?: string;
};

export type DocsDump = {
	pages: DocsPageInfo[];
	/** what's out of step between help and the code (src/bot/site/drift.ts) */
	drift: string[];
};

/** Starts the built bot without connecting it and reads its docs registry. */
export function dumpDocs(): DocsDump {
	return genDocs("pages").dump as DocsDump;
}
