// Help in Discord: one private message you move around in. It opens on the categories
// (catalog.ts); a category lists its topics with their command, what each is for and, for
// staff, where it stands on this server; Details turns the message into that topic's page:
// its short part (the docs page), an Open button for the settings it's about, and a link
// to the rest on the website. Back goes up a level, the menu jumps to any topic, and Share
// posts the page in the channel for everyone. Topics a member can't use are left out.
//
// The website shows the same topic pages, drawn as Discord draws them
// (tests/scenarios/help-site.test.ts records them), so a page is written once for both.

import {
	arg,
	button,
	callOf,
	command,
	fail,
	type Command,
	container,
	docsUrl,
	denial,
	element,
	inServer,
	layout,
	mention,
	raw,
	renderDocs,
	reply,
	row,
	section,
	select,
	separator,
	slashMention,
	textBlock,
	type Block,
	type Button,
	type Ctx,
	type Element,
	type InnerBlock,
	type Layout,
	type Response,
	type Text,
} from "../../framework";
import { areaButton, areaSummary, isArea, type Area } from "../settings/home";
import { truncate } from "../../../lib/text";
import {
	HELP_CATEGORIES,
	categoryAnchor,
	categoryOf,
	type HelpCategory,
	type HelpTopic,
} from "./catalog";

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
	title: string;
	summary: string;
	/** its command, clickable */
	command?: string;
	/** where it stands on this server (for staff) */
	state?: string;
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
			help?: string;
	  }
	| {
			k: "category";
			id: string;
			lines: Line[];
			areas: Area[];
			hidden: number;
	  }
	| {
			k: "page";
			path: string;
			/** its first line, a heading */
			head: string;
			body: string;
			state?: string;
			area?: Area;
			/** on the website: its address, and whether there's more there than here */
			site?: { url: string; more: boolean };
	  };

type HelpState = {
	/** who asked: a text command's help is public, and someone else's press opens their own */
	by: string;
	/** "home", "c:<category>" or a docs path */
	at: string;
	page: Page;
	/** the menu's topics: what the member can use */
	jump: { path: string; title: string }[];
};

type HelpMsg =
	{ t: "go"; at: string } | { t: "jump"; values: string[] } | { t: "share" };

/** The home page's intro; `help`: the help command as the reader uses it (callOf). */
const intro = (help: string) =>
	`inter·punct helps you run a Discord server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Pick a topic, or type ${help} and a command's name.`;

const HIDDEN_NOTE =
	"-# Topics for server staff are left out, as you can't use them here. The website lists every topic.";

/** Whether the member can use a topic here: everything in DMs, staff topics with their permission. */
async function canUse(ctx: Ctx, t: HelpTopic): Promise<boolean> {
	if (!t.staff || !inServer(ctx)) return true;
	return !(await denial(ctx, { guild: true, runner: [t.staff] }));
}

/** Whether the member can open settings panels (help's Open buttons, server state). */
async function canManage(ctx: Ctx): Promise<boolean> {
	return (
		inServer(ctx) &&
		!(await denial(ctx, { guild: true, runner: ["manage_server"] }))
	);
}

async function visibleTopics(
	ctx: Ctx,
	c: HelpCategory,
): Promise<{ shown: HelpTopic[]; hidden: number }> {
	const ok = await Promise.all(c.topics.map((t) => canUse(ctx, t)));
	const shown = c.topics.filter((_, i) => ok[i]);
	return { shown, hidden: c.topics.length - shown.length };
}

/** The settings area a page is about: its own, or its topic's in the catalog. */
function areaOf(ctx: Ctx, path: string): Area | undefined {
	const panel = ctx.docs.page(path)?.panel ?? topicOf(path)?.panel;
	return panel !== undefined && isArea(panel) ? panel : undefined;
}

async function stateOf(ctx: Ctx, area: Area | undefined, manage: boolean) {
	return area && manage && inServer(ctx)
		? await areaSummary(ctx, area)
		: undefined;
}

function topicOf(path: string): HelpTopic | undefined {
	for (const c of HELP_CATEGORIES)
		for (const t of c.topics) if (t.path === path) return t;
	return undefined;
}

async function titleOf(ctx: Ctx, path: string): Promise<string> {
	const title = topicOf(path)?.title;
	if (title !== undefined) return title;
	const page = ctx.docs.page(path);
	return page ? (await renderDocs(ctx, page.title)).trim() : path;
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
async function homePage(ctx: Ctx): Promise<Page> {
	let hidden = 0;
	const categories: string[] = [];
	for (const c of HELP_CATEGORIES) {
		const v = await visibleTopics(ctx, c);
		hidden += v.hidden;
		if (v.shown.length) categories.push(c.id);
	}
	const help = (await callOf(ctx, helpCommand)).markdown;
	return { k: "home", categories, hidden, help };
}

/** A category's topics this member can use, each with its state and settings area. */
async function categoryPage(ctx: Ctx, c: HelpCategory): Promise<Page> {
	const { shown, hidden } = await visibleTopics(ctx, c);
	const manage = await canManage(ctx);
	const lines: Line[] = [];
	const areas: Area[] = [];
	for (const t of shown) {
		const page = ctx.docs.page(t.path);
		if (!page) continue;
		const area = areaOf(ctx, t.path);
		if (area && manage && !areas.includes(area)) areas.push(area);
		const state = await stateOf(ctx, area, manage);
		lines.push({
			path: t.path,
			title: await titleOf(ctx, t.path),
			summary: (await renderDocs(ctx, page.description)).trim(),
			...(t.command !== undefined && {
				command: slashMention(t.command).markdown,
			}),
			...(state !== undefined && { state }),
		});
	}
	return { k: "category", id: c.id, lines, areas, hidden };
}

/** A docs page: its heading, its short part, its settings state and its website link. */
async function topicPage(ctx: Ctx, at: string): Promise<Page | undefined> {
	const page = ctx.docs.page(at);
	const dg = ctx.docs.body(at);
	if (!page || dg === undefined) return undefined;
	const text = (await renderDocs(ctx, dg)).replace(/\n\n+/g, "\n\n").trim();
	const [first = "", ...rest] = text.split("\n");
	const titled = /^#{1,3} /.test(first);
	const head = titled ? first : "## " + (await titleOf(ctx, at));
	const body = (titled ? rest.join("\n") : text).trim();
	const manage = await canManage(ctx);
	const area = areaOf(ctx, at);
	const state = await stateOf(ctx, area, manage);
	return {
		k: "page",
		path: at,
		head,
		body,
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

async function jumpList(ctx: Ctx): Promise<HelpState["jump"]> {
	const jump: HelpState["jump"] = [];
	for (const c of HELP_CATEGORIES)
		for (const t of (await visibleTopics(ctx, c)).shown)
			jump.push({ path: t.path, title: await titleOf(ctx, t.path) });
	return jump;
}

async function stateAt(ctx: Ctx, at: string): Promise<HelpState | undefined> {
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

const link = (label: string, url: string): Button<never> =>
	button({ label, url });

const helpUrl = (anchor?: string) =>
	docsUrl("/help") + (anchor ? "#" + anchor : "");

/**
 * The page's content, in one container. `for: "share"` is what Share posts: without the
 * buttons that move around the help and without the settings' state.
 */
function content(
	s: HelpState,
	{ for: shownAs }: { for: "panel" | "share" },
): Block<HelpMsg> {
	return container<HelpMsg>({}, blocksOf(s.page, shownAs === "share"));
}

function blocksOf(p: Page, shared: boolean): InnerBlock<HelpMsg>[] {
	switch (p.k) {
		case "home":
			return homeBlocks(p, shared);
		case "category":
			return categoryBlocks(p, shared);
		case "page":
			return topicBlocks(p, shared);
	}
}

type PageOf<K extends Page["k"]> = Extract<Page, { k: K }>;

const go = (label: string, at: string): Button<HelpMsg> =>
	button({ label, on: { t: "go", at } });

/** A settings line for staff: where the topic stands on this server (left out of shares). */
const stateLine = (state: string | undefined, shared: boolean) =>
	state && !shared ? `\n-# On this server: ${state}` : "";

function homeBlocks(p: PageOf<"home">, shared: boolean): InnerBlock<HelpMsg>[] {
	const blocks: InnerBlock<HelpMsg>[] = [
		section<HelpMsg>(
			raw("## inter·punct help\n" + intro(p.help ?? "`/help`")),
			link("On the website", helpUrl()),
		),
		separator(),
	];
	for (const id of p.categories) {
		const c = HELP_CATEGORIES.find((x) => x.id === id)!;
		const text = raw(`${c.icon} **${c.name}**\n-# ${c.about}`);
		const browse = go("Browse", atOf({ kind: "category", id: c.id }));
		blocks.push(shared ? textBlock(text) : section<HelpMsg>(text, browse));
	}
	if (p.hidden) blocks.push(textBlock(raw(HIDDEN_NOTE)));
	return blocks;
}

function categoryBlocks(
	p: PageOf<"category">,
	shared: boolean,
): InnerBlock<HelpMsg>[] {
	const c = HELP_CATEGORIES.find((x) => x.id === p.id)!;
	const blocks: InnerBlock<HelpMsg>[] = [
		section<HelpMsg>(
			raw(`## ${c.icon} ${c.name}\n-# ${c.about}`),
			link("On the website", helpUrl(categoryAnchor(c))),
		),
		separator(),
	];
	for (const l of p.lines) {
		const usage = l.command ? " · " + l.command : "";
		const text = raw(
			`**${l.title}**${usage}\n-# ${l.summary}` +
				stateLine(l.state, shared),
		);
		blocks.push(
			shared
				? textBlock(text)
				: section<HelpMsg>(text, go("Details", l.path)),
		);
	}
	if (!shared && p.areas.length)
		blocks.push(row<HelpMsg>(...p.areas.slice(0, 5).map(areaButton)));
	if (p.hidden) blocks.push(textBlock(raw(HIDDEN_NOTE)));
	return blocks;
}

function topicBlocks(
	p: PageOf<"page">,
	shared: boolean,
): InnerBlock<HelpMsg>[] {
	const head = raw(p.head + stateLine(p.state, shared));
	const site =
		p.site &&
		link(
			p.site.more ? "More on the website" : "On the website",
			p.site.url,
		);
	const blocks: InnerBlock<HelpMsg>[] = [
		site ? section<HelpMsg>(head, site) : textBlock(head),
	];
	if (p.body) blocks.push(textBlock(raw(p.body)));
	if (p.area && !shared) blocks.push(row<HelpMsg>(areaButton(p.area)));
	return blocks;
}

function render(s: HelpState): Layout<HelpMsg> {
	const up = parentOf(s.at);
	return layout<HelpMsg>([
		content(s, { for: "panel" }),
		row<HelpMsg>(
			select<HelpMsg>({
				placeholder: "Jump to a topic",
				options: [
					{ label: "Help home", value: HOME, default: s.at === HOME },
					...s.jump.slice(0, 24).map((j) => ({
						label: j.title.slice(0, 100),
						value: j.path,
						default: j.path === s.at,
					})),
				],
				on: { t: "jump", values: [] },
			}),
		),
		row<HelpMsg>(
			...(up
				? [
						button<HelpMsg>({
							label: "‹ Back",
							on: { t: "go", at: up },
						}),
					]
				: []),
			button<HelpMsg>({
				label: "Share",
				emoji: "📣",
				on: { t: "share" },
			}),
		),
	]);
}

/** The page as Share posts it: no buttons that move, and who shared it. */
function sharedLayout(s: HelpState, by: Text): Layout {
	return layout([
		content(s, { for: "share" }) as Block<never>,
		textBlock(raw(`-# Shared by ${by.markdown} from /help`)),
	]);
}

const TAG = { go: "g", jump: "j", share: "s" } as const;

export const helpPanel: Element<HelpState, HelpMsg> = element<
	HelpState,
	HelpMsg
>({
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
						state,
						mention({ user: ctx.user.id, ping: false }),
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

/** /help's answer: the page at `at` ("home", or a docs path), in a new private message. */
export async function openHelp(ctx: Ctx, at: string): Promise<Response> {
	const state = await stateAt(ctx, at);
	if (!state) throw new Error("no help page " + at);
	return helpPanel.create(ctx, state, { visibility: "private" });
}

const NOT_FOUND = "/errors/help-path-not-found";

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
		args: { command: "command or topic" },
		path: "/help/help/help",
		description:
			"Show help for a command or topic, or the list of topics. Give a command name, like {Code|purge} or {Code|slowmode set}, or a topic, like {Code|autodelete}. With nothing, it shows the topics by category. Only you see it, and Share posts the page for everyone.",
		extendedDescription:
			'{Heading|Common problems}\n- "That help page could not be found" → Type the command without the prefix or slash: {Code|help purge}, not {Code|help /purge}.',
		examples: [
			{
				in: "help purge",
				out: "The help page for {Command|purge}, only for you, with a link to it on the website",
			},
		],
	},
	args: {
		command: arg.optional(
			arg.words({
				description:
					"A command or topic, like purge or slowmode set (leave empty for the list)",
				// the help index: the value is the page's path, which help takes as it is
				autocomplete: (typed, ctx) =>
					ctx.docs.search(typed).map((e) => ({
						// Discord's limit on a suggestion's name
						name: truncate(`${e.title}: ${e.summary}`, 100),
						value: e.path,
					})),
			}),
		),
	},
	async run(ctx, { command: asked = "" }) {
		const path = findPage(ctx, asked);
		if (path === "/help") return await openHelp(ctx, HOME);
		if (path === undefined) {
			// an old command's name: what typing it answers, where it went or why it's gone
			const notice = ctx.docs.notice(asked);
			if (notice) return await notice(ctx);
			const summary = ctx.docs.page(NOT_FOUND)?.description ?? "";
			return fail(
				raw(
					(await renderDocs(ctx, summary)) +
						"\n\n> More Info: <" +
						docsUrl(NOT_FOUND) +
						">",
				),
			);
		}
		return await openHelp(ctx, path);
	},
});
