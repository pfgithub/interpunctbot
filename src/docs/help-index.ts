// The help index: every page help can show, with what to search it by. Built once from the
// docs registry, the same in the bot (/help's suggestions as you type, DocsLookup.search)
// and on the website (src/docs/sitegen.ts writes it as /help-index.json).

import Fuse from "fuse.js";
import { slashPlainText } from "./markup/discord";
import {
	frameworkCommandDocsPaths,
	globalCommandHelp,
	globalDocs,
} from "./registry";

export type HelpIndexEntry = {
	/** the docs path, which /help takes as it is */
	path: string;
	/** a command's name, or a topic's title */
	title: string;
	/** one line, plain text */
	summary: string;
	/** a command's names (aliases too), for the search */
	names: string[];
};

let built: HelpIndexEntry[] | undefined;
let fuse: Fuse<HelpIndexEntry> | undefined;

/** Every page that isn't hidden or an error page, commands' and topics'. */
export function helpIndex(): HelpIndexEntry[] {
	if (built) return built;
	const names = new Map<string, string[]>();
	for (const [name, path] of frameworkCommandDocsPaths)
		names.set(path, [...(names.get(path) ?? []), name]);
	built = Object.values(globalDocs)
		.filter((p) => !p.hidden && !p.error && p.path !== "/404")
		.map((p) => {
			const cmd = globalCommandHelp[p.path];
			return {
				path: p.path,
				title: cmd ? cmd.name : slashPlainText(p.summaries.title),
				summary: slashPlainText(p.summaries.description),
				names: names.get(p.path) ?? [],
			};
		})
		.sort((a, b) => a.path.localeCompare(b.path));
	return built;
}

/** The pages that best match what's typed, best first; with nothing typed, the topics. */
export function searchHelp(typed: string, limit = 25): HelpIndexEntry[] {
	const all = helpIndex();
	const q = typed.trim();
	if (!q)
		return all
			.filter(
				(e) =>
					e.path.startsWith("/help/") && !globalCommandHelp[e.path],
			)
			.slice(0, limit);
	fuse ??= new Fuse(all, {
		keys: [
			{ name: "names", weight: 3 },
			{ name: "title", weight: 2 },
			{ name: "summary", weight: 1 },
		],
		ignoreLocation: true,
		threshold: 0.4,
	});
	return fuse.search(q, { limit }).map((r) => r.item);
}
