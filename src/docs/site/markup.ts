// Docs markup → the website: markupToSite gives the page's Markdown (with markers that
// become HTML at the end, html.ts), markupToSiteText the text inside an example message
// (Discord Markdown).

import { commandDocsPath, globalCommandHelp, globalDocs } from "../registry";
import { slashPathWords } from "../../bot/slash-mentions";
import { permissionText } from "../slash-forms";
import { slashDocsPath } from "../markup/discord";
import { slashPlainText } from "../markup/plain";
import { renderMarkup, type MarkupArg } from "../markup/parse";
import type { Renderers } from "../markup/functions";
import {
	EMOJI,
	GT,
	LT,
	MENTION,
	MENTION_END,
	OPT,
	OPT_END,
	RQ,
	RQ_END,
	commandHTML,
	exampleMessage,
	plainBrackets,
	siteURL,
} from "./html";

const raw = (args: MarkupArg[], i: number) => args[i]?.raw ?? "";
const md = (args: MarkupArg[], i: number) => args[i]?.safe ?? "";

/** Docs pages and commands a page links to that don't exist: the build fails on them. */
export const missingPages = new Set<string>();

/** A docs page's title as plain text, with <required> [optional] placeholders. */
export function plainTitle(markup: string): string {
	return plainBrackets(slashPlainText(markup));
}

function summaryLine(docsPath: string): string {
	const page = globalDocs[docsPath];
	if (!page) {
		missingPages.add(docsPath);
		return "\n- " + docsPath + "\n";
	}
	const cmd = globalCommandHelp[docsPath];
	const head = cmd
		? commandHTML(
				cmd.help.usage.length
					? markupToSiteInline(cmd.help.usage)
					: cmd.name,
				docsPath,
			)
		: `[${plainTitle(page.summaries.title)}](${siteURL(docsPath)})`;
	return (
		"\n- " +
		head +
		" — " +
		markupToSiteInline(page.summaries.description) +
		"\n"
	);
}

const site: Renderers = {
	Title: (args) => "\n## " + md(args, 0) + "\n",
	Heading: (args) => "\n## " + md(args, 0) + "\n",
	List: (args) => "\n" + args.map((a) => "- " + a.safe).join("\n") + "\n",
	Command: (args) => commandHTML(raw(args, 0), args[1]?.raw),
	SlashMention: (args) => {
		// a slash command in code style, linked to its page if it has one
		const words = slashPathWords(raw(args, 0))?.join(" ") ?? raw(args, 0);
		const page = slashDocsPath(words);
		const code = "`/" + words + "`";
		return page === undefined ? code : `[${code}](${siteURL(page)})`;
	},
	Interpunct: () => MENTION + "@inter·punct" + MENTION_END,
	Perm: (args) => permissionText(raw(args, 0), raw(args, 1)),
	Optional: (args) => OPT + md(args, 0) + OPT_END,
	Required: (args) => RQ + md(args, 0) + RQ_END,
	ExampleUserMessage: (args) =>
		"\n" + exampleMessage("you", "ip!" + raw(args, 0)) + "\n",
	ExampleUserMessageNoPfx: (args) =>
		"\n" + exampleMessage("you", raw(args, 0)) + "\n",
	ExampleBotMessage: (args) =>
		"\n" + exampleMessage("bot", raw(args, 0)) + "\n",
	Role: (args) => MENTION + "@" + md(args, 0) + MENTION_END,
	Atmention: (args) => MENTION + "@" + md(args, 0) + MENTION_END,
	Channel: (args) => MENTION + "#" + md(args, 0) + MENTION_END,
	// a placeholder even outside {Required|…}
	Duration: () => RQ + "duration" + RQ_END,
	Bold: (args) => "**" + md(args, 0) + "**",
	Code: (args) => "`" + md(args, 0) + "`",
	// eslint-disable-next-line local/no-proto-key-lookup -- build-time docs generator; names come from the repo's docs
	Emoji: (args) => EMOJI[raw(args, 0)] ?? "",
	Screenshot: (args) => `![screenshot](${encodeURI(raw(args, 0))})`,
	Blockquote: (args) =>
		"\n" +
		md(args, 0)
			.split("\n")
			.map((l) => "> " + l)
			.join("\n") +
		"\n",
	Link: (args) => `[${args[1] ? md(args, 1) : md(args, 0)}](${raw(args, 0)})`,
	LinkDocs: (args) => {
		const page = globalDocs[raw(args, 0)];
		return `[${page ? plainTitle(page.summaries.title) : raw(args, 0)}](${siteURL(raw(args, 0))})`;
	},
	CmdSummary: (args) => {
		const name = raw(args, 0).toLowerCase();
		const docsPath = commandDocsPath(name);
		if (docsPath === undefined) {
			missingPages.add("command " + name);
			return "";
		}
		return summaryLine(docsPath);
	},
	LinkSummary: (args) => summaryLine(raw(args, 0)),
	Nothing: () => "",
};

/** Docs markup → the page's Markdown, with the website's markers (html.ts). */
export function markupToSite(markup: string): string {
	return renderMarkup(markup, {
		// a literal < or > stays text: a marker that becomes &lt; / &gt;
		text: (text) => text.replace(/</g, LT).replace(/>/g, GT),
		call: (fn, args) => {
			if (!Object.hasOwn(site, fn))
				throw new Error("sitegen: unknown docs function {" + fn + "}");
			return site[fn as keyof Renderers](args);
		},
	}).safe;
}

/** markupToSite on one line, for a list item. */
export function markupToSiteInline(markup: string): string {
	return markupToSite(markup)
		.replace(/\s*\n\s*/g, " ")
		.trim();
}

/** Every argument's text, one after the other. */
const joined = (args: MarkupArg[]) => args.map((a) => a.raw).join(" ");

const siteText: Renderers = {
	Command: (args) => "ip!" + raw(args, 0),
	SlashMention: (args) =>
		"/" + (slashPathWords(raw(args, 0))?.join(" ") ?? raw(args, 0)),
	Interpunct: () => "@inter·punct",
	Atmention: (args) => "@" + raw(args, 0),
	Role: (args) => "@" + raw(args, 0),
	Channel: (args) => "#" + raw(args, 0),
	// eslint-disable-next-line local/no-proto-key-lookup -- build-time docs generator; names come from the repo's docs
	Emoji: (args) => EMOJI[raw(args, 0)] ?? "",
	Bold: (args) => "**" + raw(args, 0) + "**",
	Code: (args) => "`" + raw(args, 0) + "`",
	Optional: (args) => "[" + raw(args, 0) + "]",
	Required: (args) => "<" + raw(args, 0) + ">",
	Link: (args) => raw(args, 0),
	Duration: () => "duration",
	Nothing: () => "",
	Title: joined,
	Heading: joined,
	List: joined,
	Perm: joined,
	ExampleUserMessage: joined,
	ExampleUserMessageNoPfx: joined,
	ExampleBotMessage: joined,
	Screenshot: joined,
	Blockquote: joined,
	CmdSummary: joined,
	LinkSummary: joined,
	LinkDocs: joined,
};

/** Docs markup → the text inside an example message (Discord Markdown, not site Markdown). */
export function markupToSiteText(markup: string): string {
	return renderMarkup(markup, {
		text: (text) => text,
		call: (fn, args) =>
			Object.hasOwn(siteText, fn)
				? siteText[fn as keyof Renderers](args)
				: joined(args),
	}).raw;
}
