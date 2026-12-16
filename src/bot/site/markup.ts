// Docs markup → the website: SiteMarkup.toSite gives the page's Markdown, with markers that
// become HTML at the end (html.ts).

import type { DocsRegistry } from "../framework/docs/registry";
import { slashPathWords } from "../framework/slash-mentions";
import { slashCommandLink } from "../framework/docs/slash-forms";
import { plainText } from "../framework/docs/markup/plain";
import { renderMarkup, type MarkupArg } from "../framework/docs/markup/parse";
import {
	callRenderer,
	isDocsEmoji,
	type Renderers,
} from "../framework/docs/markup/functions";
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
	commandHtml,
	escapeHtml,
	plainBrackets,
	siteUrl,
} from "./html";
import { plainOf } from "../framework";

/** Argument `i` as written, and escaped as Markdown. */
const rawArg = (args: MarkupArg[], i: number) => args[i]?.raw ?? "";
const safeArg = (args: MarkupArg[], i: number) => args[i]?.safe ?? "";

/** Docs markup → the website's Markdown, for one website build. */
export class SiteMarkup {
	private readonly renderers: Renderers;

	constructor(readonly docs: DocsRegistry) {
		this.renderers = this.siteRenderers();
	}

	/** A docs page's title as plain text, with <required> [optional] placeholders. */
	plainTitle(markup: string): string {
		return plainBrackets(plainText(this.docs, markup));
	}

	/** Docs markup → the page's Markdown, with the website's markers (html.ts). */
	toSite(markup: string): string {
		return renderMarkup(markup, {
			// a literal < or > stays text: a marker that becomes &lt; / &gt;
			text: (text) => text.replace(/</g, LT).replace(/>/g, GT),
			call: (fn, args) =>
				callRenderer(this.renderers, fn, args, () => {
					throw new Error(
						"sitegen: unknown docs function {" + fn + "}",
					);
				}),
		}).safe;
	}

	/** toSite on one line, for a list item. */
	toSiteInline(markup: string): string {
		return this.toSite(markup)
			.replace(/\s*\n\s*/g, " ")
			.trim();
	}

	/** A command reference, both forms (html.ts commandHtml). */
	command(textCommand: string, href?: string): string {
		return commandHtml(this.docs, textCommand, href);
	}

	private summaryLine(docsPath: string): string {
		const page = this.docs.page(docsPath);
		// a missing page fails the build first (DocsRegistry.check)
		if (!page) return "\n- " + docsPath + "\n";
		const cmd = this.docs.commandAt(docsPath);
		const usage = cmd?.page?.usage;
		const head = cmd
			? this.command(
					usage?.length ? this.toSiteInline(usage) : cmd.name,
					docsPath,
				)
			: `[${this.plainTitle(page.summaries.title)}](${siteUrl(docsPath)})`;
		return (
			"\n- " +
			head +
			" — " +
			this.toSiteInline(page.summaries.description) +
			"\n"
		);
	}

	private siteRenderers(): Renderers {
		const docs = this.docs;
		const said = docs.t.framework.render;
		return {
			Title: (args) => "\n## " + safeArg(args, 0) + "\n",
			// with an id: the anchor other pages link to, not one made from the text
			Heading: (args) =>
				args[1]
					? `\n<h2 id="${escapeHtml(args[1].raw)}">${safeArg(args, 0)}</h2>\n`
					: "\n## " + safeArg(args, 0) + "\n",
			List: (args) =>
				"\n" + args.map((a) => "- " + a.safe).join("\n") + "\n",
			Command: (args) => this.command(rawArg(args, 0), args[1]?.raw),
			SlashMention: (args) => {
				// a slash command in code style, linked to its page if it has one
				const words =
					slashPathWords(rawArg(args, 0))?.join(" ") ??
					rawArg(args, 0);
				return slashCommandLink(docs, words, words, siteUrl);
			},
			Interpunct: () => MENTION + "@inter·punct" + MENTION_END,
			Optional: (args) => OPT + safeArg(args, 0) + OPT_END,
			Required: (args) => RQ + safeArg(args, 0) + RQ_END,
			// what a member types: a command line of its own
			ExampleUserMessage: (args) =>
				"\n" + this.command(rawArg(args, 0)) + "\n",
			Role: (args) => MENTION + "@" + safeArg(args, 0) + MENTION_END,
			Atmention: (args) => MENTION + "@" + safeArg(args, 0) + MENTION_END,
			Channel: (args) => MENTION + "#" + safeArg(args, 0) + MENTION_END,
			// a placeholder even outside {Required|…}
			Duration: () => RQ + plainOf(said.durationSite) + RQ_END,
			Bold: (args) => "**" + safeArg(args, 0) + "**",
			Code: (args) => "`" + safeArg(args, 0) + "`",
			Emoji: (args) => {
				const name = rawArg(args, 0);
				return isDocsEmoji(name) ? EMOJI[name] : "";
			},
			Screenshot: (args) =>
				plainOf(said.screenshotImage(encodeURI(rawArg(args, 0)))),
			Blockquote: (args) =>
				"\n" +
				safeArg(args, 0)
					.split("\n")
					.map((l) => "> " + l)
					.join("\n") +
				"\n",
			Link: (args) =>
				`[${args[1] ? safeArg(args, 1) : safeArg(args, 0)}](${rawArg(args, 0)})`,
			LinkDocs: (args) => {
				const page = docs.page(rawArg(args, 0));
				return `[${page ? this.plainTitle(page.summaries.title) : rawArg(args, 0)}](${siteUrl(rawArg(args, 0))})`;
			},
			CmdSummary: (args) => {
				const name = rawArg(args, 0).toLowerCase();
				const docsPath = docs.commandPath(name);
				if (docsPath === undefined) return "";
				return this.summaryLine(docsPath);
			},
			LinkSummary: (args) => this.summaryLine(rawArg(args, 0)),
			Nothing: () => "",
		};
	}
}
