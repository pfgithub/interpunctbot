// Help drift: what keeps the help entries, the commands and the website in step. The tests
// (tests/scenarios/help-drift.test.ts, through tests/harness/dump-docs.cjs) and the website
// build (src/docs/sitegen.ts) both fail on any of these, so help can't fall behind the code:
// - every command, text or slash, has a help entry (a page, or a pageless one documented on one)
// - every link between help pages leads to a page that exists
// - every page's short part fits one help panel in Discord (SHORT_LIMIT)
// - every settings area a page names exists
// - every command has an example, and every example flow names a command that exists
// - /help's categories (src/bot/features/help/catalog.ts) list pages and commands that
//   exist, fit help's jump menu (25 choices), and each fits a row of Open buttons

import fs from "fs";
import path from "path";
import { markupToDiscord } from "./markup/discord";
import { exampleProblems } from "./example-check";
import { renderMarkup } from "./markup/parse";
import type { DocsRegistry } from "./registry";
import type { SlashNodes } from "./site/pages";
import { appPath } from "../paths";
import { isArea } from "../bot/features/settings/home";
import { HELP_CATEGORIES } from "../bot/features/help/catalog";

/**
 * The most a page's short part may take in Discord, rendered: Discord allows 4000
 * characters of text in a whole panel, and the rest is room for what /help adds around it
 * (src/bot/features/help/panel.ts).
 */
const SHORT_LIMIT = 3000;

/** Where the example flows are: each names the command whose page shows it. */
const EXAMPLE_FLOWS_DIR = "demo/flows/examples";

type SlashNode = { name?: string; type?: number; options?: SlashNode[] };

/** Every slash command a user can run, by its full name ("ticket panel"); menus aren't. */
function slashCommandNames(registered: SlashNodes): string[] {
	const names: string[] = [];
	const walk = (name: string, node: SlashNode) => {
		const subs = (node.options ?? []).filter(
			(o) => o.type === 1 || o.type === 2,
		);
		if (!subs.length) names.push(name);
		for (const s of subs) walk(name + " " + s.name, s);
	};
	for (const [name, node] of Object.entries(registered))
		// 2 and 3 are the user and message menus (right-click), not commands
		if (node.type === undefined || node.type === 1)
			walk(name, node as SlashNode);
	return names;
}

/** The docs pages a page's text links to, and the commands it summarises. */
function links(dg: string): { pages: string[]; commands: string[] } {
	const pages: string[] = [];
	const commands: string[] = [];
	renderMarkup(dg, {
		text: () => "",
		call(fn, args) {
			const first = args[0]?.raw ?? "";
			if (fn === "LinkDocs" || fn === "LinkSummary") pages.push(first);
			else if (fn === "CmdSummary") commands.push(first.toLowerCase());
			return "";
		},
	});
	return { pages, commands };
}

/** The command each example flow names. */
function exampleCommands(): string[] {
	const dir = appPath(EXAMPLE_FLOWS_DIR);
	return fs
		.readdirSync(dir)
		.filter((f) => f.endsWith(".json"))
		.map((f) => {
			const flow = JSON.parse(
				fs.readFileSync(path.join(dir, f), "utf-8"),
			) as { command?: unknown };
			return typeof flow.command === "string"
				? flow.command
				: `(${f} names no command)`;
		});
}

/** What's out of step, one line per problem; empty when help matches the code. */
export function helpDrift(
	docs: DocsRegistry,
	registered: SlashNodes,
): string[] {
	const problems: string[] = [];
	const withPages = docs.commands.filter((c) => c.page);
	const pageless = docs.commands.filter((c) => !c.page).map((c) => c.name);
	const documented = new Set([...withPages.map((c) => c.name), ...pageless]);
	// a slash command is documented under its text command's name where it has one
	const textOfSlash = new Map<string, string>();
	for (const cmd of docs.commands)
		if (cmd.slashPath && docs.slashCommandNamed(cmd.name) === cmd)
			textOfSlash.set(cmd.slashPath.join(" "), cmd.name);
	for (const name of slashCommandNames(registered)) {
		const text = textOfSlash.get(name);
		if (!documented.has(name) && !(text && documented.has(text)))
			problems.push(`/${name}: no help entry`);
	}

	const render = { slash: true, prefix: "ip!", atme: "@inter·punct" };
	for (const page of docs.pages()) {
		const docsPath = page.path;
		for (const text of [page.body, page.more ?? ""]) {
			const { pages, commands } = links(text);
			for (const p of pages)
				if (!docs.page(p))
					problems.push(`${docsPath}: links to a missing page ${p}`);
			for (const c of commands)
				if (docs.commandPath(c) === undefined)
					problems.push(
						`${docsPath}: summarises a command with no page "${c}"`,
					);
		}
		const length = markupToDiscord(docs, page.body, render).length;
		if (length > SHORT_LIMIT)
			problems.push(
				`${docsPath}: its short part takes ${length} characters in Discord, more than ${SHORT_LIMIT} (move the rest to "more", the website's part)`,
			);
		if (page.panel !== undefined && !isArea(page.panel))
			problems.push(`${docsPath}: no settings area "${page.panel}"`);
	}

	const slash = new Set(slashCommandNames(registered));
	const listed = HELP_CATEGORIES.flatMap((c) => c.topics);
	// the menu has "Help home" and a choice for each topic, and Discord allows 25
	if (listed.length > 24)
		problems.push(
			`help's categories list ${listed.length} topics: its jump menu holds 24`,
		);
	for (const c of HELP_CATEGORIES) {
		const panels = new Set(
			c.topics.flatMap((t) => {
				const panel = docs.page(t.path)?.panel ?? t.panel;
				return panel === undefined ? [] : [panel];
			}),
		);
		if (panels.size > 5)
			problems.push(
				`help category ${c.id}: ${panels.size} settings areas, a row of Open buttons holds 5`,
			);
		for (const t of c.topics) {
			if (!docs.page(t.path))
				problems.push(`help category ${c.id}: no page ${t.path}`);
			if (t.panel !== undefined && !isArea(t.panel))
				problems.push(
					`help category ${c.id}: no settings area "${t.panel}"`,
				);
			if (t.command !== undefined && !slash.has(t.command))
				problems.push(
					`help category ${c.id}: ${t.path}'s command /${t.command} doesn't exist`,
				);
		}
	}

	problems.push(
		...exampleProblems({
			commands: withPages.map(({ name, page }) => ({
				name,
				hidden: page?.help.hidden,
				examples: page?.help.examples.length ?? 0,
				noExamples: page?.help.noExamples,
			})),
			pageless,
			pages: [...docs.pages()]
				.filter((page) => !docs.commandAt(page.path))
				.map((page) => ({
					title: page.summaries.title,
					body: page.body,
					hidden: page.hidden,
				})),
			recorded: exampleCommands(),
		}),
	);
	return [...new Set(problems)];
}
