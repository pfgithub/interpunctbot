// Generates the website's pages (website/src/generated/pages) from the bot's own command
// definitions and docs pages: `node built/src/bot/main.js --gen-docs website` (npm run docs:gen).
// The output is a build product (gitignored): the website build, CI and Nix generate it.

import { promises as fs } from "fs";
import path from "path";
import type { APIApplicationCommandOption } from "discord-api-types/v10";
import {
	type DocsRegistry,
	type RegisteredPage,
} from "../framework/docs/registry";
import type {
	NamelessAPIApplicationCommand,
	SlashCommandList,
} from "../slash-commands";
import { helpDrift } from "./drift";
import { toMarkdown } from "../framework/docs/helpers";
import { logger } from "../../observability/log";
import { appPath } from "../../paths";
import { HelpIndex } from "../framework/docs/help-index";
import { escapeHtml, finishText, siteUrl } from "./html";
import { SiteDocs } from "./markup";
import type { Catalog } from "../framework/i18n";
import {
	slashReferencePage,
	commandSitePage,
	fileFor,
	frontmatter,
	hardBreaks,
	inDiscord,
	moreSection,
	commandName,
	pageProblems,
	examplesHtml,
	examplesNamed,
	withTopicExample,
	withoutSelfLinks,
	scopedDiscordCss,
	tightLists,
	type HelpSite,
	type Page,
} from "./pages";
import { COMMAND_EXAMPLES, PAGE_EXAMPLES } from "./shown-examples";
import { plainOf } from "../framework";
import { docsSeq, docsTextOf } from "../framework/docs/text";
import { env } from "../../env";
import { startSiteRecording } from "./record";

const log = logger("docs");

/** Writes the website's pages and data into `outDir` from the docs and what the bot registers. */
export async function generateSite(
	outDir: string,
	docs: DocsRegistry,
	slashCommands: SlashCommandList,
): Promise<void> {
	// what can fail fails before anything is written
	docs.check();
	checkSlashDescriptions(slashCommands);
	// help in step with the code: entries, links, short parts, areas, examples (src/bot/site/drift.ts)
	const drift = helpDrift(docs, slashCommands);
	if (drift.length)
		throw new Error("sitegen: help is out of step:\n" + drift.join("\n"));
	// the string review's recording: the texts of the catalogs' entries marked, once the
	// checks have read them as they are (./record.ts)
	const record =
		env.stringsRecordDir === undefined
			? undefined
			: startSiteRecording(env.stringsRecordDir);

	const site = new SiteDocs(docs);
	const contentDir = path.join(outDir, "src/generated/pages");
	const generatedDir = path.join(outDir, "src/generated");
	const recordedSite = await readRecordedSite(generatedDir);

	// hidden pages (owner and debug commands) are only for help
	// in Discord: a link to one from a page that is generated is a broken link
	const sitePagesIn = [...docs.pages()]
		.filter((page) => !page.hidden)
		.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
	const paths = sitePagesIn.map((page) => page.path);
	const pages = sitePages(
		site,
		docs,
		sitePagesIn,
		recordedSite,
		slashCommands,
	).map(withoutSelfLinks);
	const problems = pages.flatMap(pageProblems);
	if (problems.length)
		throw new Error(
			"sitegen: pages that aren't right:\n" + problems.join("\n"),
		);

	// the previous output
	await fs.rm(contentDir, { recursive: true, force: true });
	await writePages(docs.t, contentDir, pages);

	await fs.mkdir(generatedDir, { recursive: true });
	await writeAssets(outDir, docs);
	await fs.writeFile(
		path.join(generatedDir, "sidebar.json"),
		JSON.stringify(sidebarOf(site, docs, paths), null, "\t") + "\n",
		"utf-8",
	);
	await writeLists(generatedDir, docs, paths);
	await writeTopgg(generatedDir, docs);
	await record?.(outDir);
	log.info("pages generated", { pages: pages.length, dir: contentDir });
}

/** The recorded examples (docs:record), or none yet. */
async function readRecordedSite(generatedDir: string): Promise<HelpSite> {
	try {
		return JSON.parse(
			await fs.readFile(path.join(generatedDir, "discord.json"), "utf-8"),
		) as HelpSite;
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
		return { examples: [] };
	}
}

/** Every generated page: each of `docsPages`, then the slash command reference. */
function sitePages(
	site: SiteDocs,
	docs: DocsRegistry,
	docsPages: RegisteredPage[],
	recordedSite: HelpSite,
	slashCommands: SlashCommandList,
): Page[] {
	const paths = docsPages.map((page) => page.path);
	const pages: Page[] = [];
	for (const page of docsPages) {
		const docsPath = page.path;
		const cmd = docs.commandAt(docsPath);
		// a command's page is titled with the command as it's typed: "/purge", "ip!spoiler"
		const title = cmd?.page
			? commandName(cmd)
			: site.plainTitle(page.summaries.title);
		const description = site.plainTitle(page.summaries.description);
		let body =
			docsPath === "/index"
				? homePage(site, docs, recordedSite.examples)
				: cmd?.page
					? commandSitePage(
							site,
							cmd,
							cmd.page,
							examplesNamed(
								recordedSite.examples,
								COMMAND_EXAMPLES.get(cmd.name) ?? [],
							),
						)
					: // the text /help shows in Discord, as a web page, and the rest of it
						(TOPICS.includes(docsPath)
							? withTopicExample(
									docs.t,
									docs,
									site.toSite(page.body),
									examplesNamed(
										recordedSite.examples,
										PAGE_EXAMPLES.get(docsPath) ?? [],
									),
								)
							: site.toSite(page.body)) +
						moreSection(site, page.more);
		// the page title is the frontmatter title; drop a leading duplicate heading
		body = body
			.replace(/^\s*## [^\n]*\n/, "")
			.replace(
				/^(<div class="ip-docs">)<h2 id="[^"]*">[^<]*<\/h2>/,
				"$1",
			);
		// where it's set up in Discord, before the rest
		if (!cmd?.page) body = inDiscord(site, docs, page.panel) + body;
		pages.push({
			file: fileFor(docsPath, paths),
			path: siteUrl(docsPath),
			title,
			description,
			body,
		});
	}
	pages.push({
		file: "help/slash-commands.md",
		path: "/help/slash-commands/",
		title: plainOf(docs.t.framework.site.slashCommandsTitle),
		description: plainOf(docs.t.framework.site.slashCommandsDescription),
		body: slashReferencePage(docs, slashCommands),
	});

	return pages;
}

/** Each page as a Markdown file with its frontmatter. */
async function writePages(
	t: Catalog,
	contentDir: string,
	pages: Page[],
): Promise<void> {
	for (const p of pages) {
		const full =
			frontmatter({
				title: p.title,
				description: p.description,
				path: p.path,
			}) +
			hardBreaks(
				tightLists(finishText(t, p.body).replace(/\n{3,}/g, "\n\n")),
			).trim() +
			"\n";
		const file = path.join(contentDir, p.file);
		await fs.mkdir(path.dirname(file), { recursive: true });
		await fs.writeFile(file, full, "utf-8");
	}
}

type Item = { label: string; link: string; children?: Item[] };

/** The help topics, in the order of the /help overview (src/bot/features/help/pages.ts). */
const TOPICS = [
	"/help/configuration",
	"/help/messages",
	"/help/ticket",
	"/help/buttons",
	"/help/quickrank",
	"/help/customcommands",
	"/help/speedrun",
	"/help/autodelete",
	"/help/channels",
	"/help/administration",
	"/help/emoji",
	"/help/games",
	"/help/fun",
];

/**
 * The sidebar, shaped like a Discord server: a few channels, then the HELP category; each
 * help channel lists its pages under it, like threads.
 */
function sidebarOf(site: SiteDocs, docs: DocsRegistry, paths: string[]) {
	const label = (docsPath: string) =>
		// every page the index lists exists (a missing one fails the build)
		site.plainTitle(docs.page(docsPath)!.summaries.title).toLowerCase();
	const words = docs.t.framework.site.sidebar;
	const top: [string, string?][] = [
		["/index", plainOf(words.home)],
		["/about", label("/about")],
		["/updates", label("/updates")],
		["/privacy", label("/privacy")],
		["/tos", label("/tos")],
	];
	const names = new Map([
		["/help/customcommands", plainOf(words.customCommands)],
		["/help/speedrun", "speedrun.com"],
	]);
	const categories: [string, string][] = TOPICS.filter((p) =>
		docs.page(p),
	).map((p) => [p, names.get(p) ?? label(p)]);
	const used = new Set<string>([
		"/help",
		"/help/start",
		...top.map((t) => t[0]),
		...categories.map((c) => c[0]),
	]);
	// a command's page is named as it's typed: "/autodelete", "ip!eval"
	const name = (p: string) => {
		const cmd = docs.commandAt(p);
		return cmd ? commandName(cmd) : label(p);
	};
	const item = ([p, given]: [string, string?]): Item => ({
		label: given ?? name(p),
		link: siteUrl(p),
	});
	const known = new Set(paths);
	// the pages a page links to, in the order it does
	const linksOf = (p: string) => {
		const page = docs.page(p)!;
		const html = site.toSite(
			page.more ? docsSeq(page.body, page.more) : page.body,
		);
		const out: string[] = [];
		for (const m of html.matchAll(/href="(\/[^"#?]*)/g)) {
			const target = m[1]!.replace(/\/$/, "");
			if (known.has(target) && !out.includes(target)) out.push(target);
		}
		return out;
	};
	// each topic holds the pages it links to, in its order: a page under a topic's own path
	// stays there; any other goes to the topic that links to it nearest its start (the
	// one it's most about), and the overview keeps what no topic links to
	const shown = categories.filter((cat) => docs.page(cat[0]));
	const links = new Map(
		[...shown.map((c) => c[0]), "/help"].map((c) => [c, linksOf(c)]),
	);
	const owner = new Map<string, string>();
	for (const c of shown)
		for (const p of links.get(c[0])!)
			if (p.startsWith(c[0] + "/") && !used.has(p)) owner.set(p, c[0]);
	const best = new Map<string, number>();
	for (const c of shown)
		links.get(c[0])!.forEach((p, i) => {
			if (used.has(p) || p.startsWith(c[0] + "/")) return;
			if (owner.has(p) && !best.has(p)) return;
			if (i < (best.get(p) ?? Infinity)) {
				best.set(p, i);
				owner.set(p, c[0]);
			}
		});
	for (const p of links.get("/help")!)
		if (!owner.has(p) && !used.has(p)) owner.set(p, "/help");
	const kidsOf = (c: string) => {
		const kids = links.get(c)!.filter((p) => owner.get(p) === c);
		kids.forEach((k) => used.add(k));
		return kids.map((k) => item([k]));
	};
	const helpItems: Item[] = [
		{
			label: plainOf(words.overview),
			link: "/help/",
			children: kidsOf("/help"),
		},
		{ label: plainOf(words.gettingStarted), link: "/help/start/" },
		{
			label: plainOf(words.allSlashCommands),
			link: "/help/slash-commands/",
		},
		...shown.map((c) => ({ ...item(c), children: kidsOf(c[0]) })),
	];
	// what no topic links to: retired commands, jokes, and the rest
	const rest = paths.filter((p) => !used.has(p) && p.startsWith("/help/"));
	return [
		{ items: top.filter((t) => docs.page(t[0])).map(item) },
		{ title: words.help, items: helpItems },
		{
			title: words.more,
			collapsed: true,
			items: rest.map((k) => item([k])),
		},
	];
}

/**
 * The home page: what inter·punct is, with buttons to add it and to start, a card for each
 * help topic, an example, and the links.
 */
function homePage(
	site: SiteDocs,
	docs: DocsRegistry,
	examples: HelpSite["examples"],
): string {
	const t = docs.t;
	const words = t.framework.site.home;
	const text = t.help.pages.index;
	const cards = TOPICS.flatMap((p) => {
		const page = docs.page(p);
		if (!page) return [];
		return [
			`<a class="ip-card" href="${escapeHtml(siteUrl(p))}"><strong>${escapeHtml(site.plainTitle(page.summaries.title))}</strong><span>${escapeHtml(site.plainTitle(page.summaries.description))}</span></a>`,
		];
	});
	const shown = examplesHtml(
		examplesNamed(examples, PAGE_EXAMPLES.get("/index") ?? []),
	);
	return [
		`<div class="ip-hero"><p class="ip-lede">${escapeHtml(plainOf(text.summary))}</p>${site.toSite(docsTextOf(text.intro))}<p class="ip-actions"><a class="ip-button ip-primary" href="/invite/">${escapeHtml(plainOf(words.add))}</a><a class="ip-button" href="/help/start/">${escapeHtml(plainOf(words.start))}</a></p></div>`,
		"## " + plainOf(words.topics),
		`<div class="ip-cards">${cards.join("")}</div>`,
		...(shown ? ["## " + plainOf(words.example), shown] : []),
		"## " + plainOf(words.links),
		site.toSite(docsTextOf(text.links)),
	].join("\n\n");
}

/** The recorded examples' styles, the bot's emojis, and the search index. */
async function writeAssets(outDir: string, docs: DocsRegistry): Promise<void> {
	await fs.mkdir(path.join(outDir, "public"), { recursive: true });
	// the recorded examples' styles and the bot's emojis they show
	await fs.writeFile(
		path.join(outDir, "public", "discord.css"),
		scopedDiscordCss(
			await fs.readFile(appPath("demo/ui/discord.css"), "utf-8"),
		),
	);
	await fs.cp(
		appPath("assets/emojis"),
		path.join(outDir, "public", "emojis"),
		{
			recursive: true,
		},
	);
	// the same index /help suggests from (src/bot/framework/docs/help-index.ts), for the website's search
	await fs.writeFile(
		path.join(outDir, "public", "help-index.json"),
		JSON.stringify(
			new HelpIndex(docs).entries.map((e) => ({
				...e,
				url: siteUrl(e.path),
			})),
		) + "\n",
	);
}

/** The pages the bot links to, and the hidden ones it shows without a link: for the link checker. */
async function writeLists(
	generatedDir: string,
	docs: DocsRegistry,
	paths: string[],
): Promise<void> {
	await fs.writeFile(
		path.join(generatedDir, "bot-pages.json"),
		JSON.stringify(paths.map(siteUrl), null, "\t") + "\n",
		"utf-8",
	);
	await fs.writeFile(
		path.join(generatedDir, "hidden-pages.json"),
		JSON.stringify(
			[...docs.pages()]
				.filter((page) => page.hidden)
				.map((page) => page.path)
				.sort()
				.map(siteUrl),
			null,
			"\t",
		) + "\n",
		"utf-8",
	);
}

/** top.gg's description: /help's text (/help always exists; a missing one fails the build). */
async function writeTopgg(
	generatedDir: string,
	docs: DocsRegistry,
): Promise<void> {
	const topgg = toMarkdown(docs, docs.page("/help")!.body);
	if (topgg.length < 300)
		throw new Error(
			"Top.gg text must be at least 300 characters in length",
		);
	await fs.writeFile(path.join(generatedDir, "topgg.md"), topgg, "utf-8");
}

/** Discord shows slash descriptions as plain text (tests/scenarios/boot.test.ts checks the same). */
function checkSlashDescriptions(slashCommands: SlashCommandList): void {
	const markup: string[] = [];
	const checkSlash = (
		where: string,
		node: NamelessAPIApplicationCommand | APIApplicationCommandOption,
	) => {
		if (node.description?.includes("{"))
			markup.push(where + ": " + node.description);
		const options = "options" in node ? (node.options ?? []) : [];
		for (const o of options) checkSlash(where + " " + o.name, o);
	};
	for (const [name, cmd] of slashCommands) checkSlash("/" + name, cmd);
	if (markup.length)
		throw new Error(
			"sitegen: slash descriptions with helper calls:\n" +
				markup.join("\n"),
		);
}
