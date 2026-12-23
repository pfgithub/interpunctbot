// A feature is everything one part of the bot adds: commands, persistent elements,
// stateless routes, gateway event hooks (events.ts) and docs pages that aren't a command's.
// The registry indexes the list of features (src/bot/features/list.ts) for dispatch and
// refuses duplicates when the bot starts.

import type { Command, SlashGroup } from "./command";
import type { AnyElement } from "./elements";
import { ELEMENT_PREFIX } from "./elements/custom-id";
import { FORM_PREFIX } from "./elements/forms";
import { FRESH_PREFIX } from "./elements/press";
import type { FeatureEvents } from "./events";
import {
	MESSAGE_ACTION_PREFIX,
	type MessageCommand,
	type UserCommand,
} from "./menu";
import type { MovedSlash, MovedTo } from "./notices";
import type { AnyRoute } from "./routes";
import type { TextFallback } from "./text";
import type { AnyTimedEvent } from "./timers";
import type { SetupCount } from "../../observability/db-stats";
import type { Ctx, FetchedMessage, GuildCtx } from "./context";
import type { Text } from "./markup";
import type { Response } from "./response";
import type { ErrorPageText } from "./docs/registry";
import { settingsAreasOf, type SettingsArea } from "./settings-area";
import { localize, type Catalog, type LocalizedPlain } from "./i18n";
import { docsTextOf } from "./docs/text";

/**
 * A docs page that isn't a command's (in docs text): a guide or topic page, or
 * an error page whose overview is what the bot replies with (src/bot/framework/docs/registry.ts topicPage,
 * errorDocsPage). Shown by help, on the website and in argument errors.
 *
 * A guide or topic page is a help entry, written once for both places: `short` is what
 * /help shows in Discord and fits one panel; `more` is the rest, on the website only, and
 * the panel links to it.
 */
export type DocsPage =
	| {
			path: string;
			title: LocalizedPlain;
			summary: LocalizedPlain;
			/** what /help shows in Discord, and the start of the website's page */
			short: LocalizedPlain;
			/** the rest: on the website only, where the panel's "More on the website" leads */
			more?: LocalizedPlain;
			/**
			 * the id of the settings area it's about (settings-area.ts): an Open button in
			 * Discord, "In Discord: /settings → …" on the website
			 */
			panel?: string;
			/** not on the website, as a command with CommandText.hidden (src/bot/framework/docs/registry.ts) */
			hidden?: true;
	  }
	| {
			path: string;
			error: ErrorPageDef;
	  };

/** An error page's text (docs/registry.ts ErrorPageText), from the catalog. */
type ErrorPageDef = {
	overview: LocalizedPlain;
	detail: LocalizedPlain;
	mainPath: string;
};

/** A topic page's text in `t`'s locale. */
export function localizeTopicPage(
	page: Exclude<DocsPage, { error: unknown }>,
	t: Catalog,
) {
	return {
		...page,
		title: docsTextOf(localize(page.title, t)),
		summary: docsTextOf(localize(page.summary, t)),
		short: docsTextOf(localize(page.short, t)),
		more:
			page.more === undefined
				? undefined
				: docsTextOf(localize(page.more, t)),
	};
}

/** An error page's text in `t`'s locale. */
export function localizeErrorPage(
	error: ErrorPageDef,
	t: Catalog,
): ErrorPageText {
	return {
		overview: docsTextOf(localize(error.overview, t)),
		detail: docsTextOf(localize(error.detail, t)),
		mainPath: error.mainPath,
	};
}

/** A topic page: a guide or a feature's page, not a command's. */
export function docsPage(
	page: Exclude<DocsPage, { error: unknown }>,
): DocsPage {
	return page;
}

/** An error page: what an argument or permission error links to. */
export function errorPage(path: string, error: ErrorPageDef): DocsPage {
	return { path, error };
}

export type Feature = {
	name: string;
	commands?: Command[];
	/** descriptions of the slash groups this feature's commands are in */
	slashGroups?: SlashGroup[];
	elements?: AnyElement[];
	/**
	 * Element kinds a redesign replaced, whose buttons are still on posted messages: a press
	 * of one answers, privately, where its job is done now (notices.ts, as `moved()` does
	 * for a command).
	 */
	retiredElements?: { kind: string; now: MovedTo }[];
	/**
	 * Slash commands a rename replaced, by their words ("msgs setup"): Discord can still
	 * offer one for a while after it's gone, and using it answers, privately, where it is now
	 * (notices.ts movedSlash; `moved()` is the text form's).
	 */
	movedSlash?: MovedSlash[];
	routes?: AnyRoute[];
	/** kinds of work it schedules for later (timers.ts) */
	timedEvents?: AnyTimedEvent[];
	/** run in feature-list order (events.ts) */
	events?: FeatureEvents;
	/** right-click a message, Apps: registered in feature-list order (menu.ts) */
	messageCommands?: MessageCommand[];
	/** right-click a member, Apps: registered in feature-list order (menu.ts) */
	userCommands?: UserCommand[];
	/** text commands that no command name matched (text.ts), in feature-list order */
	textFallback?: TextFallback;
	docsPages?: DocsPage[];
	/** its part of /settings (settings-area.ts) */
	settingsArea?: SettingsArea;
	/** what it counts as set up in a server, for the product stats (db-stats.ts) */
	setupCounts?: SetupCount[];
	/** its part of /diagnose: where to get help with it, when it's set up in the server (ctx.features) */
	diagnose?(ctx: GuildCtx): Promise<Text | undefined>;
	/**
	 * Its own editor for a message it made (welcome: a posted welcome's form), for the
	 * message tools' Edit; undefined for any other message (ctx.features).
	 */
	messageEditor?(
		ctx: Ctx,
		message: FetchedMessage,
	): Promise<Response | undefined>;
	/**
	 * Told the stored elements (any feature's) that retention is about to delete because
	 * nobody used them (src/jobs/retention.ts): the games count the unfinished ones.
	 */
	elementsPurged?(rows: readonly { kind: string; state: string }[]): void;
};

function add<T>(map: Map<string, T>, key: string, value: T, what: string) {
	if (map.has(key)) throw new Error(`two ${what} named "${key}"`);
	map.set(key, value);
}

export class FeatureRegistry {
	/** every text name (aliases too) → its command */
	readonly text = new Map<string, Command>();
	/** slash words joined by spaces → the command */
	readonly slash = new Map<string, Command>();
	readonly slashGroups = new Map<string, LocalizedPlain>();
	readonly elements = new Map<string, AnyElement>();
	/** a retired element kind → where its job is done now */
	readonly retiredElements = new Map<string, MovedTo>();
	/** an old slash command's words → where it is now */
	readonly movedSlash = new Map<string, MovedSlash>();
	readonly routes = new Map<string, AnyRoute>();
	readonly timedEvents = new Map<string, AnyTimedEvent>();
	readonly setupCounts: SetupCount[] = [];
	/** each message command, by its name */
	readonly messageCommands = new Map<string, MessageCommand>();
	/** each user command, by its name */
	readonly userCommands = new Map<string, UserCommand>();
	/** the message commands that had a button in the old menus, by its id */
	readonly oldMenuButtons = new Map<string, MessageCommand>();
	readonly textFallbacks: TextFallback[] = [];
	/** docs path → page */
	readonly docsPages = new Map<string, DocsPage>();
	/** the settings areas, in the hub's order */
	readonly settingsAreas: readonly SettingsArea[];

	/** A feature's elements, and the kinds it retired (no kind can be both). */
	private addElements(f: Feature): void {
		for (const e of f.elements ?? [])
			add(this.elements, e.kind, e, "elements");
		for (const r of f.retiredElements ?? []) {
			if (this.elements.has(r.kind))
				throw new Error(`the element ${r.kind} is retired and in use`);
			add(this.retiredElements, r.kind, r.now, "retired elements");
		}
	}

	/** `f`'s commands: text, slash (and the moved ones and groups), message and user. */
	private addCommands(f: Feature): void {
		for (const c of f.commands ?? []) {
			for (const name of c.textNames)
				add(this.text, name, c, "text commands");
			if (c.slashPath)
				add(this.slash, c.slashPath.join(" "), c, "slash commands");
		}
		for (const m of f.movedSlash ?? [])
			add(this.movedSlash, m.path, m, "moved slash commands");
		for (const g of f.slashGroups ?? [])
			add(this.slashGroups, g.slashGroup, g.description, "slash groups");
		for (const c of f.messageCommands ?? []) {
			add(this.messageCommands, c.name, c, "message commands");
			if (c.oldId !== undefined)
				add(this.oldMenuButtons, c.oldId, c, "old menu buttons");
		}
		for (const c of f.userCommands ?? [])
			add(this.userCommands, c.name, c, "user commands");
	}

	/** Every slash command's groups are described, and none is also a command, moved or not. */
	private checkSlashTree(): void {
		for (const path of this.movedSlash.keys())
			if (this.slash.has(path))
				throw new Error(`/${path} is a command and a moved one`);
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

	constructor(features: readonly Feature[]) {
		for (const f of features) {
			this.addCommands(f);
			this.addElements(f);
			for (const r of f.routes ?? []) {
				if (
					r.prefix === ELEMENT_PREFIX ||
					r.prefix === MESSAGE_ACTION_PREFIX ||
					r.prefix === FORM_PREFIX ||
					r.prefix === FRESH_PREFIX
				)
					throw new Error(`the route prefix ${r.prefix} is taken`);
				add(this.routes, r.prefix, r, "routes");
			}
			for (const e of f.timedEvents ?? [])
				add(this.timedEvents, e.kind, e, "timed events");
			this.setupCounts.push(...(f.setupCounts ?? []));
			if (f.textFallback) this.textFallbacks.push(f.textFallback);
			for (const p of f.docsPages ?? [])
				add(this.docsPages, p.path, p, "docs pages");
		}
		this.settingsAreas = settingsAreasOf(features);
		const areaIds = new Map<string, SettingsArea>();
		const areaTags = new Map<string, SettingsArea>();
		for (const a of this.settingsAreas) {
			add(areaIds, a.id, a, "settings areas");
			add(areaTags, a.tag, a, "settings area tags");
		}
		this.checkSlashTree();
		this.checkNoticeAreas(areaIds);
	}

	/** Every moved command's Open button names an area a feature gives. */
	private checkNoticeAreas(areas: ReadonlyMap<string, SettingsArea>): void {
		const named = [
			...[...this.text.values()].map((c) =>
				"notice" in c.docs ? c.docs.area : undefined,
			),
			...[...this.movedSlash.values()].map((m) => m.area),
		];
		for (const area of named)
			if (area !== undefined && !areas.has(area))
				throw new Error(
					`a moved command opens the unknown area ${area}`,
				);
	}
}
