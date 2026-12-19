// Help drift: what keeps the help entries, the commands and the website in step. The tests
// (tests/gen-docs/help-drift.test.ts, through tests/harness/gen-docs/pages-preload.cjs) and the website
// build (src/bot/site/sitegen.ts) both fail on any of these, so help can't fall behind the code:
// - every command, text or slash, has a help entry (a page, or a pageless one documented on one)
// - every page's short part fits one help panel in Discord (SHORT_LIMIT)
// - every settings area a page names exists
// - every command's page shows an example (src/bot/site/shown-examples.ts), every example
//   is shown on some page, and every example flow names a command that exists
// - /help's categories (src/bot/features/help/catalog.ts) list pages and commands that
//   exist, fit help's jump menu (25 choices), and each fits a row of Open buttons
// Links between pages and references to commands are checked when the docs are built
// (src/bot/framework/docs/registry.ts DocsRegistry).

import fs from "fs";
import path from "path";
import { toDiscord, toPlain } from "../framework/docs/helpers";
import { callsIn } from "../framework/docs/text";
import { render } from "../framework/text-tree";
import { isRecord } from "../../lib/is-record";
import { COMMAND_EXAMPLES, PAGE_EXAMPLES } from "./shown-examples";
import { exampleProblems } from "./example-check";
import type { DocsRegistry } from "../framework/docs/registry";
import type { SlashCommandList } from "../slash-commands";
import { slashLeaves } from "./slash-leaves";
import { appPath } from "../../paths";
import { HELP_CATEGORIES } from "../features/help";

/**
 * The most a page's short part may take in Discord, rendered: Discord allows 4000
 * characters of text in a whole panel, and the rest is room for what /help adds around it
 * (src/bot/features/help/panel.ts).
 */
const SHORT_LIMIT = 3000;

/** Where the example flows are: each names the command whose page shows it. */
const EXAMPLE_FLOWS_DIR = "demo/flows/examples";

/** Every slash command a user can run, by its full name ("ticket panel"). */
function slashCommandNames(registered: SlashCommandList): string[] {
	return slashLeaves(registered).map((leaf) => leaf.words.join(" "));
}

/** Each example flow's file and the command it names, if it names one. */
function exampleFlows(): {
	file: string;
	command?: string;
	form?: "slash" | "text";
}[] {
	const dir = appPath(EXAMPLE_FLOWS_DIR);
	return fs
		.readdirSync(dir)
		.filter((file) => file.endsWith(".json"))
		.map((file) => {
			const flow: unknown = JSON.parse(
				fs.readFileSync(path.join(dir, file), "utf-8"),
			);
			const command = isRecord(flow) ? flow.command : undefined;
			const form = isRecord(flow) ? flow.form : undefined;
			return {
				file,
				...(typeof command === "string" && { command }),
				...((form === "slash" || form === "text") && { form }),
			};
		});
}

/** What's out of step, one line per problem; empty when help matches the code. */
export function helpDrift(
	docs: DocsRegistry,
	registered: SlashCommandList,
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
	const slashNames = slashCommandNames(registered);
	for (const name of slashNames) {
		const text = textOfSlash.get(name);
		if (!documented.has(name) && !(text && documented.has(text)))
			problems.push(`/${name}: no help entry`);
	}

	const shown = { slash: true, prefix: "ip!", botMention: "@inter·punct" };
	for (const page of docs.pages()) {
		const docsPath = page.path;
		const length = render(toDiscord(docs, page.body, shown)).length;
		if (length > SHORT_LIMIT)
			problems.push(
				`${docsPath}: its short part takes ${length} characters in Discord, more than ${SHORT_LIMIT} (move the rest to "more", the website's part)`,
			);
		if (
			page.panel !== undefined &&
			docs.settingsAreaName(page.panel) === undefined
		)
			problems.push(`${docsPath}: no settings area "${page.panel}"`);
	}

	const slash = new Set(slashNames);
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
			if (
				t.panel !== undefined &&
				docs.settingsAreaName(t.panel) === undefined
			)
				problems.push(
					`help category ${c.id}: ${t.path}'s settings area "${t.panel}" doesn't exist`,
				);
			if (t.command !== undefined && !slash.has(t.command))
				problems.push(
					`help category ${c.id}: ${t.path}'s command /${t.command} doesn't exist`,
				);
		}
	}

	const flows = exampleFlows();
	for (const flow of flows)
		if (flow.command === undefined)
			problems.push(
				`${EXAMPLE_FLOWS_DIR}/${flow.file}: names no command`,
			);
	problems.push(
		...exampleProblems({
			commands: withPages.map(({ name, page, slashPath, textNames }) => ({
				name,
				hidden: page?.docs.hidden,
				forms: [
					...(slashPath ? (["slash"] as const) : []),
					...(textNames.length ? (["text"] as const) : []),
				],
				noExamples: page?.docs.noExamples,
				shown: COMMAND_EXAMPLES.get(name) ?? [],
			})),
			pageExamples: [...PAGE_EXAMPLES].map(([at, files]) => ({
				path: at,
				shown: files,
				exists: docs.page(at) !== undefined,
			})),
			pageless,
			pages: [...docs.pages()]
				.filter((page) => !docs.commandAt(page.path))
				.map((page) => ({
					title: toPlain(docs, page.summaries.title),
					// it shows an example: {Example|…}
					hasExample: callsIn(page.body).some(
						(c) => c.fn === "Example",
					),
					hidden: page.hidden,
				})),
			recorded: flows.flatMap(({ file, command, form }) =>
				command === undefined
					? []
					: [{ file, command, ...(form && { form }) }],
			),
		}),
	);
	return [...new Set(problems)];
}
