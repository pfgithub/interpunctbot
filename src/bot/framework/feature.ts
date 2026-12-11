// A feature is everything one part of the bot adds: commands, persistent elements,
// stateless routes, gateway event hooks (events.ts) and docs pages that aren't a command's.
// The registry indexes the list of features (src/bot/features/index.ts) for dispatch and
// refuses duplicates when the bot starts.

import type { Command, SlashGroup } from "./command";
import type { AnyElement } from "./elements";
import type { FeatureEvents } from "./events";
import { MESSAGE_ACTION_PREFIX, type MessageAction } from "./menu";
import type { AnyRoute } from "./routes";
import type { TextFallback } from "./text";
import type { AnyTimedEvent } from "./timers";

/**
 * A docs page that isn't a command's (DG markup until Phase 5): a guide or topic page, or
 * an error page whose overview is what the bot replies with (NewRouter.ts addDocsWebPage,
 * addErrorDocsPage). Shown by help, on the website and in argument errors.
 */
export type DocsPage =
	| { path: string; title: string; summary: string; body: string }
	| {
			path: string;
			error: { overview: string; detail: string; mainPath: string };
	  };

export type Feature = {
	name: string;
	commands?: Command[];
	/** descriptions of the slash groups this feature's commands are in */
	slashGroups?: SlashGroup[];
	elements?: AnyElement[];
	routes?: AnyRoute[];
	/** kinds of work it schedules for later (timers.ts) */
	timedEvents?: AnyTimedEvent[];
	/** run in feature-list order (events.ts) */
	events?: FeatureEvents;
	/** offered in the message context menu, in feature-list order (menu.ts) */
	messageActions?: MessageAction[];
	/** text commands that no command name matched (text.ts), in feature-list order */
	textFallback?: TextFallback;
	docsPages?: DocsPage[];
};

/** The element custom_id prefix (elements.ts); no route may take it. */
const ELEMENT_PREFIX = "E";

function add<T>(map: Map<string, T>, key: string, value: T, what: string) {
	if (map.has(key)) throw new Error(`two ${what} named "${key}"`);
	map.set(key, value);
}

export class Registry {
	/** every text name (aliases too) → its command */
	readonly text = new Map<string, Command>();
	/** slash words joined by spaces → the command */
	readonly slash = new Map<string, Command>();
	readonly slashGroups = new Map<string, string>();
	readonly elements = new Map<string, AnyElement>();
	readonly routes = new Map<string, AnyRoute>();
	readonly timedEvents = new Map<string, AnyTimedEvent>();
	readonly messageActions = new Map<string, MessageAction>();
	readonly textFallbacks: TextFallback[] = [];
	/** docs path → page */
	readonly docsPages = new Map<string, DocsPage>();

	constructor(features: readonly Feature[]) {
		for (const f of features) {
			for (const c of f.commands ?? []) {
				for (const name of c.textNames)
					add(this.text, name, c, "text commands");
				if (c.slashPath)
					add(this.slash, c.slashPath.join(" "), c, "slash commands");
			}
			for (const g of f.slashGroups ?? [])
				add(
					this.slashGroups,
					g.slashGroup,
					g.description,
					"slash groups",
				);
			for (const e of f.elements ?? [])
				add(this.elements, e.kind, e, "elements");
			for (const r of f.routes ?? []) {
				if (
					r.prefix === ELEMENT_PREFIX ||
					r.prefix === MESSAGE_ACTION_PREFIX
				)
					throw new Error(`the route prefix ${r.prefix} is taken`);
				add(this.routes, r.prefix, r, "routes");
			}
			for (const e of f.timedEvents ?? [])
				add(this.timedEvents, e.kind, e, "timed events");
			for (const a of f.messageActions ?? [])
				add(this.messageActions, a.id, a, "message actions");
			if (f.textFallback) this.textFallbacks.push(f.textFallback);
			for (const p of f.docsPages ?? [])
				add(this.docsPages, p.path, p, "docs pages");
		}
		for (const path of this.slash.keys()) {
			const words = path.split(" ");
			for (let i = 1; i < words.length; i++) {
				const group = words.slice(0, i).join(" ");
				if (this.slash.has(group))
					throw new Error(`/${group} is a command and a group`);
				if (!this.slashGroups.has(group))
					throw new Error(`/${group} needs a slashGroup description`);
			}
		}
	}
}

/**
 * Framework text names that would take commands from the old router's: the same name, or
 * one a word-prefix of the other (a framework `x y` would take `ip!x y …` from an old `x`
 * that reads `y` as an argument, and the reverse). Top-level names move whole (2.2).
 */
export function textNameClashes(
	ours: Iterable<string>,
	old: readonly string[],
): string[] {
	const clashes: string[] = [];
	for (const f of ours)
		for (const o of old)
			if (f === o || f.startsWith(o + " ") || o.startsWith(f + " "))
				clashes.push(`ip!${f} (framework) and ip!${o} (old router)`);
	return clashes;
}
