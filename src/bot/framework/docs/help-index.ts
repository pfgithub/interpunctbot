// The help index: every page help can show, with what to search it by. Built once from the
// docs, the same in the bot (/help's suggestions as you type, DocsLookup.search) and on the
// website (src/bot/site/sitegen.ts writes it as /help-index.json).

import Fuse from "fuse.js";
import { toPlain, toPlainNode } from "./helpers";
import { Plain } from "../i18n";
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

/** A page the search found, with its title and summary as texts that keep their trees. */
export type HelpIndexMatch = HelpIndexEntry & {
	shown: { title: Plain; summary: Plain };
};

export class HelpIndex {
	/** Every page that isn't hidden or an error page, commands' and topics'. */
	readonly entries: readonly HelpIndexEntry[];
	private fuse: Fuse<HelpIndexEntry> | undefined;
	/** each entry's title and summary as texts, by its path */
	private readonly shown = new Map<string, HelpIndexMatch["shown"]>();

	constructor(private readonly docs: DocsRegistry) {
		const names = new Map<string, string[]>();
		for (const cmd of docs.commands) {
			if (!cmd.page) continue;
			for (const name of [cmd.name, ...cmd.textNames]) {
				// a name belongs to the command it is the own name of, else the first with it as an alias (DocsRegistry.command)
				if (docs.commandPath(name) !== cmd.page.path) continue;
				const list = names.get(cmd.page.path) ?? [];
				if (!list.includes(name)) list.push(name);
				names.set(cmd.page.path, list);
			}
		}
		this.entries = [...docs.pages()]
			.filter((p) => !p.hidden && !p.error && p.path !== NOT_FOUND_PAGE)
			.map((p) => {
				this.shown.set(p.path, {
					title: new Plain(toPlainNode(docs, p.summaries.title)),
					summary: new Plain(
						toPlainNode(docs, p.summaries.description),
					),
				});
				return {
					path: p.path,
					title: toPlain(docs, p.summaries.title),
					summary: toPlain(docs, p.summaries.description),
					names: names.get(p.path) ?? [],
				};
			})
			.sort((a, b) => a.path.localeCompare(b.path));
	}

	/** The pages that best match what's typed, best first; with nothing typed, the topics. */
	search(typed: string, limit = 25): HelpIndexMatch[] {
		return this.find(typed, limit).map((e) => ({
			...e,
			// every entry has its texts (the constructor)
			shown: this.shown.get(e.path)!,
		}));
	}

	private find(typed: string, limit: number): HelpIndexEntry[] {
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
