// Help in Discord: one private message you move around in. It opens on the categories
// (catalog.ts); a category lists its topics with their commands, what each is for and, for
// staff, where it stands on this server; Details turns the message into that topic's page:
// its short part (the docs page) with each `###` part closed under its heading, Details
// beside the lines that link to another page, an Open button for the settings it's about,
// and a link to the rest on the website. Back goes up a level, the menu jumps to any topic,
// and Share posts the page in the channel for everyone. Topics a member can't use are left
// out. Help for what has no page opens on the categories, under the closest pages.
//
// The website shows the same topic pages, drawn as Discord draws them
// (tests/scenarios/help-site.test.ts records them), so a page is written once for both.

import {
	areaButton,
	arg,
	callsIn,
	collapsible,
	docsCall,
	gallery,
	mostThatFit,
	MAX_COLLAPSIBLE_ITEMS,
	MAX_COLLAPSIBLE_TEXT,
	MAX_GALLERY_ITEMS,
	type ItemBlock,
	HELP_PAGE_PREFIX,
	inactive,
	route,
	button,
	callOf,
	code,
	command,
	loadCommandPrefix,
	type Command,
	container,
	docsUrl,
	denial,
	element,
	inServer,
	layout,
	localize,
	MAX_SELECT_OPTIONS,
	mention,
	renderDocs,
	reply,
	row,
	section,
	select,
	separator,
	slashMention,
	textBlock,
	userMarkdown,
	userPlain,
	type Block,
	type Button,
	type Catalog,
	type Ctx,
	type Element,
	type InnerBlock,
	type Layout,
	Plain,
	type Response,
	type Text,
	type TextNode,
	treeText,
	manageServer,
	MAX_SELECT_OPTION_TEXT,
} from "../../framework";
import {
	HELP_CATEGORIES,
	categoryAnchor,
	categoryOf,
	type HelpCategory,
	type HelpTopic,
} from "./catalog";
import { markdownOf } from "../../framework";
import { markdownToPlain } from "../../../lib/discord-markdown";

/**
 * Where the panel is. Stored in the panel's state and carried by its buttons as one string
 * (`at`): "home", "c:<category id>" or a docs path; placeOf and atOf read and write it.
 */
type Place =
	| { kind: "home" }
	| { kind: "category"; id: string }
	| { kind: "page"; path: string };

const HOME = "home";
const CATEGORY = "c:";

function placeOf(at: string): Place {
	if (at === HOME) return { kind: "home" };
	if (at.startsWith(CATEGORY))
		return { kind: "category", id: at.slice(CATEGORY.length) };
	return { kind: "page", path: at };
}

function atOf(place: Place): string {
	if (place.kind === "home") return HOME;
	if (place.kind === "category") return CATEGORY + place.id;
	return place.path;
}

/** A topic as a category lists it. */
type Line = {
	path: string;
	title: Stored;
	summary: Stored;
	/** its command, clickable */
	command?: Stored;
	/** where it stands on this server (for staff) */
	state?: Stored;
};

/**
 * What a page shows, worked out when it's opened (rendering can't wait on the database).
 * Stored in the panel's state, so its tag keeps the short stored name `k`.
 */
type Page =
	| {
			k: "home";
			categories: string[];
			hidden: number;
			/** the help command as the reader uses it; pages stored before it show /help */
			help?: Stored;
			/** what was asked when help has no page for it, and the pages closest to it */
			missing?: { asked: Stored; closest: Line[] };
	  }
	| {
			k: "category";
			id: string;
			lines: Line[];
			hidden: number;
	  }
	| {
			k: "page";
			path: string;
			/** its first line, a heading */
			head: Stored;
			body: Stored;
			state?: Stored;
			/** the id of the settings area it's about */
			area?: string;
			/** on the website: its address, and whether there's more there than here */
			site?: { url: string; more: boolean };
			/** the lines of `body` that link to another page */
			links?: Link[];
			/** the lines of `body` that are a screenshot */
			shots?: Shot[];
	  };

/**
 * A link to another page in a page's body, as the body's markdown shows it: a line that is
 * the link (`whole`: a page's or a command's summary) or a line with it in a sentence.
 */
type Link = { md: string; path: string; whole: boolean };

/** A screenshot in a page's body: its line's markdown, its address and its alt text. */
type Shot = { md: string; url: string; alt?: string };

type State = {
	/** who asked: a text command's help is public, and someone else's press opens their own */
	by: string;
	/** "home", "c:<category>" or a docs path */
	at: string;
	page: Page;
	/** the menu's topics: what the member can use */
	jump: { path: string; title: Stored }[];
};

type Msg =
	{ t: "go"; at: string } | { t: "jump"; values: string[] } | { t: "share" };

/**
 * Text the panel worked out when the page was opened (rendered docs, a command as the
 * reader uses it, a settings area's summary), as stored in its state: its tree, or its
 * markdown in a panel opened before they were stored as trees.
 */
type Stored = TextNode | string;

const stored = (s: Stored): Text =>
	typeof s === "string" ? userMarkdown(s) : treeText(s);

/** `node` trimmed, each run of blank lines made one; `from` and `to`: only those lines of it. */
const linesOf = (node: TextNode, from = 0, to?: number): TextNode => ({
	k: "lines",
	from,
	...(to !== undefined && { to }),
	node,
});

/** Whether the member can use a topic here: everything in DMs, staff topics with their permission. */
async function canUse(ctx: Ctx, t: HelpTopic): Promise<boolean> {
	if (!t.staff || !inServer(ctx)) return true;
	return !(await denial(ctx, { guild: true, runner: [t.staff] }));
}

/** Whether the member can open settings panels (help's Open buttons, server state). */
async function canManage(ctx: Ctx): Promise<boolean> {
	return inServer(ctx) && !(await denial(ctx, manageServer));
}

async function visibleTopics(
	ctx: Ctx,
	c: HelpCategory,
): Promise<{ shown: HelpTopic[]; hidden: number }> {
	const ok = await Promise.all(c.topics.map((t) => canUse(ctx, t)));
	const shown = c.topics.filter((_, i) => ok[i]);
	return { shown, hidden: c.topics.length - shown.length };
}

/** The id of the settings area a page is about: its own, or its topic's in the catalog. */
function areaOf(ctx: Ctx, path: string): string | undefined {
	const panel = ctx.docs.page(path)?.panel ?? topicOf(path)?.panel;
	return panel !== undefined && ctx.features.settingsArea(panel)
		? panel
		: undefined;
}

async function stateOf(ctx: Ctx, area: string | undefined, manage: boolean) {
	if (!area || !manage || !inServer(ctx)) return undefined;
	const summary = await ctx.features.settingsArea(area)?.summary?.(ctx);
	if (summary === undefined) return undefined;
	// an Unlocalized summary (a test feature's) is markdown as written
	return typeof summary === "string"
		? userMarkdown(summary).node
		: summary.node;
}

function topicOf(path: string): HelpTopic | undefined {
	for (const c of HELP_CATEGORIES)
		for (const t of c.topics) if (t.path === path) return t;
	return undefined;
}

async function titleOf(ctx: Ctx, path: string): Promise<TextNode> {
	const title = topicOf(path)?.title;
	if (title !== undefined) return localize(title, ctx.t).node;
	const page = ctx.docs.page(path);
	return page
		? linesOf((await renderDocs(ctx, page.title)).node)
		: userPlain(path).node;
}

/** Works out what the page at `at` shows for this member. */
async function pageAt(ctx: Ctx, at: string): Promise<Page | undefined> {
	const place = placeOf(at);
	if (place.kind === "home") return await homePage(ctx);
	if (place.kind === "category") {
		const c = HELP_CATEGORIES.find((x) => x.id === place.id);
		return c && (await categoryPage(ctx, c));
	}
	return await topicPage(ctx, at);
}

/** The categories with something this member can use, and how many topics are hidden. */
async function homePage(ctx: Ctx): Promise<PageOf<"home">> {
	let hidden = 0;
	const categories: string[] = [];
	for (const c of HELP_CATEGORIES) {
		const v = await visibleTopics(ctx, c);
		hidden += v.hidden;
		if (v.shown.length) categories.push(c.id);
	}
	const help = (await callOf(ctx, helpCommand)).node;
	return { k: "home", categories, hidden, help };
}

/** A category's topics this member can use, each with its state and settings area. */
async function categoryPage(ctx: Ctx, c: HelpCategory): Promise<Page> {
	const { shown, hidden } = await visibleTopics(ctx, c);
	const manage = await canManage(ctx);
	const lines: Line[] = [];
	for (const t of shown) {
		const state = await stateOf(ctx, areaOf(ctx, t.path), manage);
		const line = await lineOf(ctx, t.path, t);
		if (line)
			lines.push({ ...line, ...(state !== undefined && { state }) });
	}
	return { k: "category", id: c.id, lines, hidden };
}

/** A page as a list shows it: its title, its commands and its summary. */
async function lineOf(
	ctx: Ctx,
	path: string,
	topic = topicOf(path),
): Promise<Line | undefined> {
	const page = ctx.docs.page(path);
	if (!page) return undefined;
	const commands = [topic?.command ?? []].flat();
	return {
		path,
		title: await titleOf(ctx, path),
		summary: linesOf((await renderDocs(ctx, page.description)).node),
		...(commands.length && {
			command: commands
				.map((c): Text => slashMention(c))
				.reduce((all, c) => ctx.t.help.panel.nextCommand(all, c)).node,
		}),
	};
}

/** A docs page: its heading, its short part, its settings state and its website link. */
async function topicPage(ctx: Ctx, at: string): Promise<Page | undefined> {
	const page = ctx.docs.page(at);
	const docs = ctx.docs.body(at);
	if (!page || docs === undefined) return undefined;
	const text = (await renderDocs(ctx, docs)).node;
	const first = linesOf(text, 0, 1);
	const titled = /^#{1,3} /.test(markdownOf(treeText(first)));
	const head = titled
		? first
		: ctx.t.help.panel.pageTitle(treeText(await titleOf(ctx, at))).node;
	const body = titled ? linesOf(linesOf(text, 1)) : linesOf(text);
	const manage = await canManage(ctx);
	const area = areaOf(ctx, at);
	const state = await stateOf(ctx, area, manage);
	const { links, shots } = await linksIn(ctx, docs);
	return {
		k: "page",
		path: at,
		head,
		body,
		...(links.length && { links }),
		...(shots.length && { shots }),
		...(state !== undefined && { state }),
		...(area && manage && { area }),
		...(!page.hidden && {
			site: {
				url:
					docsUrl(at) +
					(ctx.surface === "text" ? "?syntax=text" : "") +
					(page.more ? "#more" : ""),
				more: page.more === true,
			},
		}),
	};
}

/**
 * The links and screenshots in a page's docs text, each with its markdown as the page
 * shows it, so its line can be found in the rendered page.
 */
async function linksIn(
	ctx: Ctx,
	docs: TextNode,
): Promise<{ links: Link[]; shots: Shot[] }> {
	const links: Link[] = [];
	const shots: Shot[] = [];
	const shownAs = async (call: TextNode) =>
		markdownOf(await renderDocs(ctx, call));
	for (const { fn, args } of callsIn(docs)) {
		const [first = "", alt] = args;
		// a value worked out by the code: its line can't be told
		if (args.some((a) => a.includes("${…}"))) continue;
		if (fn === "Screenshot") {
			shots.push({
				md: await shownAs(docsCall(fn, ...args)),
				url: first,
				...(alt !== undefined && { alt }),
			});
			continue;
		}
		const path =
			fn === "CmdSummary"
				? ctx.docs.commandPath(first.toLowerCase())
				: fn === "LinkSummary" || fn === "LinkDocs"
					? first
					: undefined;
		if (path === undefined || !ctx.docs.page(path)) continue;
		links.push({
			md: await shownAs(docsCall(fn, first)),
			path,
			whole: fn !== "LinkDocs",
		});
	}
	return { links, shots };
}

async function jumpList(ctx: Ctx): Promise<State["jump"]> {
	const jump: State["jump"] = [];
	for (const c of HELP_CATEGORIES)
		for (const t of (await visibleTopics(ctx, c)).shown)
			jump.push({ path: t.path, title: await titleOf(ctx, t.path) });
	return jump;
}

async function stateAt(ctx: Ctx, at: string): Promise<State | undefined> {
	const page = await pageAt(ctx, at);
	return page && { by: ctx.user.id, at, page, jump: await jumpList(ctx) };
}

/** One level up: a topic's category, a category's home. */
function parentOf(at: string): string | undefined {
	const place = placeOf(at);
	if (place.kind === "home") return undefined;
	if (place.kind === "category") return HOME;
	const c = categoryOf(place.path);
	return atOf(c ? { kind: "category", id: c.id } : { kind: "home" });
}

const link = (label: Plain, url: string): Button<never> =>
	button({ label, url });

const helpUrl = (anchor?: string) =>
	docsUrl("/help") + (anchor ? "#" + anchor : "");

/**
 * The page's content, in one container. `nav` makes the buttons that move between pages
 * and open settings: the panel has them; a shared page has none (and no settings lines),
 * so its blocks carry no messages.
 */
function content<M>(t: Catalog, s: State, nav?: Nav<M>): Block<M> {
	return container<M>({}, blocksOf(t, s.page, nav));
}

/** A button to the page at `at`. */
type Go<M> = (label: Plain, at: string) => Button<M>;
/**
 * The panel's buttons: to another page, and to a settings area's page (by its id);
 * `links`: how many of a page's links get a Details button (the rest are text), so the
 * page fits Discord's limits.
 */
type Nav<M> = {
	go: Go<M>;
	open: (area: string) => Button<M> | undefined;
	links: number;
};

function blocksOf<M>(
	t: Catalog,
	p: Page,
	nav: Nav<M> | undefined,
): InnerBlock<M>[] {
	switch (p.k) {
		case "home":
			return homeBlocks(t, p, nav);
		case "category":
			return categoryBlocks(t, p, nav);
		case "page":
			return topicBlocks(t, p, nav);
	}
}

type PageOf<K extends Page["k"]> = Extract<Page, { k: K }>;

const goTo: Go<Msg> = (label, at) => button({ label, on: { t: "go", at } });

/** Where a topic stands on this server, for staff: left out of shares (`shared`). */
const stateText = (state: Stored | undefined, shared: boolean) =>
	state && !shared ? stored(state) : undefined;

/** Pages as a list shows them, each with its Details button when there's `nav`. */
function lineBlocks<M>(
	t: Catalog,
	lines: readonly Line[],
	nav: Nav<M> | undefined,
): InnerBlock<M>[] {
	return lines.map((l) => {
		const text = t.help.panel.topic(
			stored(l.title),
			l.command === undefined ? undefined : stored(l.command),
			stored(l.summary),
			stateText(l.state, !nav),
		);
		return nav
			? section<M>(text, nav.go(t.help.panel.details, l.path))
			: textBlock(text);
	});
}

function homeBlocks<M>(
	t: Catalog,
	p: PageOf<"home">,
	nav: Nav<M> | undefined,
): InnerBlock<M>[] {
	const go = nav?.go;
	const blocks: InnerBlock<M>[] = [];
	if (p.missing) {
		blocks.push(
			textBlock(
				p.missing.closest.length
					? t.help.panel.notFoundClosest(stored(p.missing.asked))
					: t.help.panel.notFound(stored(p.missing.asked)),
			),
			...lineBlocks(t, p.missing.closest, nav),
			separator(),
		);
	}
	blocks.push(
		section<M>(
			t.help.panel.home(
				p.help === undefined ? code("/help") : stored(p.help),
			),
			link(t.help.panel.onWebsite, helpUrl()),
		),
		separator(),
	);
	for (const id of p.categories) {
		const c = HELP_CATEGORIES.find((x) => x.id === id)!;
		const text = t.help.panel.category(
			c.icon,
			localize(c.name, t),
			localize(c.about, t),
		);
		const at = atOf({ kind: "category", id: c.id });
		blocks.push(
			go
				? section<M>(text, go(t.help.panel.browse, at))
				: textBlock(text),
		);
	}
	if (p.hidden) blocks.push(textBlock(t.help.panel.hidden));
	return blocks;
}

function categoryBlocks<M>(
	t: Catalog,
	p: PageOf<"category">,
	nav: Nav<M> | undefined,
): InnerBlock<M>[] {
	const c = HELP_CATEGORIES.find((x) => x.id === p.id)!;
	return [
		section<M>(
			t.help.panel.categoryHeading(
				c.icon,
				localize(c.name, t),
				localize(c.about, t),
			),
			link(t.help.panel.onWebsite, helpUrl(categoryAnchor(c, t))),
		),
		separator(),
		...lineBlocks(t, p.lines, nav),
		...(p.hidden ? [textBlock(t.help.panel.hidden)] : []),
	];
}

function topicBlocks<M>(
	t: Catalog,
	p: PageOf<"page">,
	nav: Nav<M> | undefined,
): InnerBlock<M>[] {
	const head = t.help.panel.heading(stored(p.head), stateText(p.state, !nav));
	const site =
		p.site &&
		link(
			p.site.more ? t.help.panel.moreOnWebsite : t.help.panel.onWebsite,
			p.site.url,
		);
	const blocks: InnerBlock<M>[] = [
		site ? section<M>(head, site) : textBlock(head),
		...bodyBlocks(t, p, nav),
	];
	const open = p.area === undefined ? undefined : nav?.open(p.area);
	if (open) blocks.push(row<M>(open));
	return blocks;
}

/** A `### ` heading line, and its words. */
const HEADING = /^### (.+)$/;

/**
 * A page's body as Discord shows it: what comes before its first `### ` heading as it is,
 * and each heading's part closed, under its heading (the website shows it all). A line that
 * links to another page has a Details button beside it, and screenshots are pictures.
 */
function bodyBlocks<M>(
	t: Catalog,
	p: PageOf<"page">,
	nav: Nav<M> | undefined,
): InnerBlock<M>[] {
	const node = stored(p.body).node;
	const lines = markdownOf(treeText(linesOf(node))).split("\n");
	const lineText = (from: number, to: number) =>
		treeText(linesOf(node, from, to));
	let links = nav?.links ?? 0;
	/** the page a line links to, when it's one page and it gets a button */
	const linkOf = (line: string): string | undefined => {
		if (!nav || links <= 0) return undefined;
		const paths = new Set(
			(p.links ?? [])
				.filter((l) => (l.whole ? line === l.md : line.includes(l.md)))
				.map((l) => l.path),
		);
		return paths.size === 1 ? [...paths][0] : undefined;
	};
	const shotOf = (line: string) => p.shots?.find((x) => x.md === line);

	/** lines `from` to `to` as blocks: text, links beside their button, pictures */
	const part = (from: number, to: number): ItemBlock<M>[] => {
		const out: ItemBlock<M>[] = [];
		let run = from;
		const flush = (end: number) => {
			let a = run;
			let b = end;
			while (a < b && !lines[a]!.trim()) a++;
			while (b > a && !lines[b - 1]!.trim()) b--;
			if (a < b) out.push(textBlock(lineText(a, b)));
		};
		for (let i = from; i < to; i++) {
			const line = lines[i]!;
			const path = linkOf(line);
			if (path !== undefined) {
				flush(i);
				links--;
				out.push(
					section<M>(
						lineText(i, i + 1),
						nav!.go(t.help.panel.details, path),
					),
				);
				run = i + 1;
				continue;
			}
			if (!shotOf(line)) continue;
			flush(i);
			// the screenshots that follow each other, blank lines between them, in one gallery
			const media: Parameters<typeof gallery>[0] = [];
			let j = i;
			while (j < to && media.length < MAX_GALLERY_ITEMS) {
				const shot = shotOf(lines[j]!);
				if (shot)
					media.push({
						url: shot.url,
						...(shot.alt !== undefined && {
							description: new Plain({
								k: "rendered",
								node: linesOf(node, j, j + 1),
								s: shot.alt,
							}),
						}),
					});
				else if (lines[j]!.trim()) break;
				j++;
			}
			out.push(gallery(media));
			i = j - 1;
			run = j;
		}
		flush(to);
		return out;
	};

	const starts = lines.flatMap((l, i) => (HEADING.test(l) ? [i] : []));
	const blocks: InnerBlock<M>[] = part(0, starts[0] ?? lines.length);
	const items = starts.flatMap((start, n) => {
		const inside = part(start + 1, starts[n + 1] ?? lines.length);
		if (!inside.length) return [];
		const words = markdownToPlain(lines[start]!.replace(HEADING, "$1"));
		return [
			{
				label: new Plain({
					k: "cut",
					max: MAX_COLLAPSIBLE_TEXT,
					node: {
						k: "rendered",
						node: linesOf(node, start, start + 1),
						s: words,
					},
				}),
				blocks: inside,
			},
		];
	});
	for (let i = 0; i < items.length; i += MAX_COLLAPSIBLE_ITEMS)
		blocks.push(
			collapsible<M>(...items.slice(i, i + MAX_COLLAPSIBLE_ITEMS)),
		);
	return blocks;
}

/** How many Details buttons a page's links could have. */
const linkCount = (p: Page) => (p.k === "page" ? (p.links?.length ?? 0) : 0);

/**
 * The jump menu's choices: Help home and every topic; past what a menu holds, Help home,
 * the categories and the topics of the one the panel is in, so every topic is a choice or
 * in a category that is.
 */
function jumpOptions(t: Catalog, s: State) {
	const option = (title: Stored, value: string) => ({
		// a title worked out when the page was opened
		label:
			typeof title === "string"
				? userPlain(title.slice(0, MAX_SELECT_OPTION_TEXT))
				: new Plain({
						k: "cut",
						max: MAX_SELECT_OPTION_TEXT,
						mark: "",
						node: title,
					}),
		value,
		default: value === s.at,
	});
	const home = {
		label: t.help.panel.helpHome,
		value: HOME,
		default: s.at === HOME,
	};
	if (s.jump.length < MAX_SELECT_OPTIONS)
		return [home, ...s.jump.map((j) => option(j.title, j.path))];
	const here = placeOf(s.at);
	const current =
		here.kind === "category"
			? HELP_CATEGORIES.find((c) => c.id === here.id)
			: here.kind === "page"
				? categoryOf(here.path)
				: undefined;
	const categories = HELP_CATEGORIES.filter((c) =>
		s.jump.some((j) => categoryOf(j.path) === c),
	).map((c) => {
		const at = atOf({ kind: "category", id: c.id });
		return {
			label: t.help.panel.jumpCategory(c.icon, localize(c.name, t)),
			value: at,
			default: at === s.at,
		};
	});
	const topics = s.jump
		.filter((j) => current && categoryOf(j.path) === current)
		.map((j) => option(j.title, j.path));
	return [home, ...categories, ...topics].slice(0, MAX_SELECT_OPTIONS);
}

function render(s: State, ctx: Ctx): Layout<Msg> {
	const up = parentOf(s.at);
	const open = (id: string) => {
		const area = ctx.features.settingsArea(id);
		return area && areaButton(area, ctx.t);
	};
	const build = (links: number) =>
		layout<Msg>([
			content(ctx.t, s, { go: goTo, open, links }),
			row<Msg>(
				select<Msg>({
					placeholder: ctx.t.help.panel.jump,
					options: jumpOptions(ctx.t, s),
					on: { t: "jump", values: [] },
				}),
			),
			row<Msg>(
				...(up
					? [
							button<Msg>({
								label: ctx.t.help.panel.back,
								on: { t: "go", at: up },
							}),
						]
					: []),
				button<Msg>({
					label: ctx.t.help.panel.share,
					emoji: "📣",
					on: { t: "share" },
				}),
			),
		]);
	return build(mostThatFit(linkCount(s.page), build));
}

/** The page as Share posts it: no buttons that move, and who shared it. */
function sharedLayout(t: Catalog, s: State, by: Text, help: Text): Layout {
	return layout([content(t, s), textBlock(t.help.panel.shared(by, help))]);
}

const TAG = { go: "g", jump: "j", share: "s" } as const;

export const helpPanel: Element<State, Msg> = element({
	kind: "HELP",
	openedBy: { slash: "help", text: "help" },
	encode: (msg) =>
		msg.t === "go"
			? [TAG.go, msg.at]
			: [msg.t === "jump" ? TAG.jump : TAG.share],
	decode([tag, ...rest]) {
		if (tag === TAG.go && rest[0] !== undefined)
			return { t: "go", at: rest[0] };
		if (tag === TAG.jump) return { t: "jump", values: rest };
		if (tag === TAG.share) return { t: "share" };
		return undefined;
	},
	render,
	async update(state, msg, ctx) {
		if (msg.t === "share")
			return {
				response: reply(
					sharedLayout(
						ctx.t,
						state,
						mention({ user: ctx.user.id, ping: false }),
						slashMention("help"),
					),
					{ visibility: "public" },
				),
			};
		const at = msg.t === "go" ? msg.at : msg.values[0];
		const next = at === undefined ? undefined : await stateAt(ctx, at);
		if (!next) return {};
		// someone else's help (a text command's, which everyone sees): theirs stays as it is
		if (ctx.user.id !== state.by)
			return {
				response: await helpPanel.create(ctx, next, {
					visibility: "private",
				}),
			};
		return { state: next };
	},
});

/** How many pages help suggests for what it has no page for. */
const CLOSEST = 3;
/** How much of what was asked help repeats. */
const MAX_ASKED = 50;

/**
 * Help for what has no page: the home page, under a line saying so and the pages closest
 * to what was asked (the help index's best matches, else the command closest to it).
 */
async function notFound(
	ctx: Ctx,
	typed: string,
	asked: string,
): Promise<Response> {
	const home = await homePage(ctx);
	const closest: Line[] = [];
	const paths = ctx.docs.search(asked).map((e) => e.path);
	const meant = ctx.docs.closestCommand(asked.split(" ")[0] ?? "");
	const meantPath =
		meant === undefined ? undefined : ctx.docs.commandPath(meant);
	if (!paths.length && meantPath !== undefined) paths.push(meantPath);
	for (const path of paths) {
		if (closest.length >= CLOSEST) break;
		const topic = topicOf(path);
		if (topic && !(await canUse(ctx, topic))) continue;
		const line = await lineOf(ctx, path);
		if (line) closest.push(line);
	}
	const shown = code(
		typed.length > MAX_ASKED ? typed.slice(0, MAX_ASKED) + "…" : typed,
	).node;
	const state: State = {
		by: ctx.user.id,
		at: HOME,
		page: { ...home, missing: { asked: shown, closest } },
		jump: await jumpList(ctx),
	};
	return helpPanel.create(ctx, state, { visibility: "private" });
}

/** /help's answer: the page at `at` ("home", or a docs path), in a new private message. */
export async function openHelp(ctx: Ctx, at: string): Promise<Response> {
	const state = await stateAt(ctx, at);
	if (!state) throw new Error("no help page " + at);
	return helpPanel.create(ctx, state, { visibility: "private" });
}

/**
 * The Help button under errors (the framework's helpButton): the page at its path, as a new
 * private help panel.
 */
export const helpPageButton = route({
	prefix: HELP_PAGE_PREFIX,
	parse: ([path]) => (path ? { path } : undefined),
	async handle(ctx, { path }): Promise<Response> {
		const state = await stateAt(ctx, path);
		// a page the docs no longer have: as a button that's no longer active
		if (!state) return inactive(ctx.t);
		return helpPanel.create(ctx, state, { visibility: "private" });
	},
});

/**
 * What was asked, as help looks it up: a command as it's typed, `/purge`, `ip!purge` or
 * with the server's prefix (`!purge`, `pls purge`), is asked as `purge` when that names a
 * page or an old command. A docs path (`/help/…`, as the help index suggests it) and
 * anything else stay as they are.
 */
async function lookedUp(ctx: Ctx, typed: string): Promise<string> {
	if (findPage(ctx, typed) !== undefined) return typed;
	const prefix = await loadCommandPrefix(ctx);
	const lower = typed.toLowerCase();
	for (const p of [prefix, "ip!", "/"]) {
		if (!p || !lower.startsWith(p.toLowerCase())) continue;
		const rest = typed.slice(p.length).trimStart();
		if (rest && (findPage(ctx, rest) ?? ctx.docs.notice(rest))) return rest;
	}
	return typed;
}

/** The docs page for what was asked; undefined if there is none. */
function findPage(ctx: Ctx, asked: string): string | undefined {
	const candidates = [
		asked || "/help",
		"/help/" + asked.split(" ").join("/"),
		ctx.docs.commandPath(asked.toLowerCase()),
	];
	return candidates.find(
		(path) => path !== undefined && ctx.docs.body(path) !== undefined,
	);
}

export const helpCommand: Command = command({
	name: "help",
	docs: {
		args: { command: (t) => t.help.command.label },
		path: "/help/help/help",
		description: (t) => t.help.command.description,
		extendedDescription: (t) => t.help.command.extendedDescription,
		examples: (t) => t.help.command.examples,
	},
	args: {
		command: arg.optional(
			arg.words({
				description: (t) => t.help.command.arg,
				// the help index: the value is the page's path, which help takes as it is
				autocomplete: (typed, ctx) =>
					ctx.docs.search(typed).map((e) => ({
						// the framework cuts the name to Discord's limit
						name: ctx.t.help.command.suggestion(
							e.shown.title,
							e.shown.summary,
						),
						value: e.path,
					})),
			}),
		),
	},
	async run(ctx, { command: typed = "" }) {
		const asked = await lookedUp(ctx, typed);
		const path = findPage(ctx, asked);
		if (path === "/help") return await openHelp(ctx, HOME);
		if (path === undefined) {
			// an old command's name: what typing it answers, where it went or why it's gone
			const notice = ctx.docs.notice(asked);
			if (notice) return await notice(ctx);
			// a slash subcommand (speedrun wr): the page the help index has under its name
			const words = asked.toLowerCase().split(" ");
			const found =
				words.length > 1
					? ctx.docs
							.search(asked)
							.find((e) => e.title.toLowerCase() === words.at(-1))
					: undefined;
			if (found) return await openHelp(ctx, found.path);
			return await notFound(ctx, typed, asked);
		}
		return await openHelp(ctx, path);
	},
});
