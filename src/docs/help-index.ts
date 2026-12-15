// The help index: every page help can show, with what to search it by. Built once from the
// docs, the same in the bot (/help's suggestions as you type, DocsLookup.search) and on the
// website (src/docs/sitegen.ts writes it as /help-index.json).

import Fuse from "fuse.js";
import { slashPlainText } from "./markup/plain";
import { NOT_FOUND_PAGE, type DocsRegistry } from "./registry";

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

export class HelpIndex {
	/** Every page that isn't hidden or an error page, commands' and topics'. */
	readonly entries: readonly HelpIndexEntry[];
	private fuse: Fuse<HelpIndexEntry> | undefined;

	constructor(private readonly docs: DocsRegistry) {
		const names = new Map<string, string[]>();
		for (const cmd of docs.commands) {
			if (!cmd.page) continue;
			for (const name of [cmd.name, ...cmd.textNames]) {
				// a name belongs to the first command that has it (DocsRegistry.command)
				if (docs.commandPath(name) !== cmd.page.path) continue;
				const list = names.get(cmd.page.path) ?? [];
				if (!list.includes(name)) list.push(name);
				names.set(cmd.page.path, list);
			}
		}
		this.entries = [...docs.pages()]
			.filter((p) => !p.hidden && !p.error && p.path !== NOT_FOUND_PAGE)
			.map((p) => {
				const cmd = docs.commandAt(p.path);
				return {
					path: p.path,
					title: cmd
						? cmd.name
						: slashPlainText(docs, p.summaries.title),
					summary: slashPlainText(docs, p.summaries.description),
					names: names.get(p.path) ?? [],
				};
			})
			.sort((a, b) => a.path.localeCompare(b.path));
	}

	/** The pages that best match what's typed, best first; with nothing typed, the topics. */
	search(typed: string, limit = 25): HelpIndexEntry[] {
		const q = typed.trim();
		if (!q)
			return this.entries
				.filter(
					(e) =>
						e.path.startsWith("/help/") &&
						!this.docs.commandAt(e.path),
				)
				.slice(0, limit);
		this.fuse ??= new Fuse(this.entries, {
			keys: [
				{ name: "names", weight: 3 },
				{ name: "title", weight: 2 },
				{ name: "summary", weight: 1 },
			],
			ignoreLocation: true,
			threshold: 0.4,
		});
		return this.fuse.search(q, { limit }).map((r) => r.item);
	}
}
