// Docs text → the website. A docs text is Discord markdown with helper calls: the calls are
// bound for the website (commands with both forms, placeholder pills, mention chips), and
// the markdown is drawn as Discord draws it, by the renderer the demo draws messages with
// (src/lib/discord-markdown.ts). What a helper shows as HTML waits in the markdown as a
// token until the markdown is drawn.

import type { DocsRegistry } from "../framework/docs/registry";
import { slashPathWords } from "../framework/slash-mentions";
import { slashDocsPath } from "../framework/docs/slash-forms";
import { toPlain, type Helpers } from "../framework/docs/helpers";
import { docsSeq, isDocsEmoji, type DocsText } from "../framework/docs/text";
import { bindCalls, str, type TextNode } from "../framework/text-tree";
import { renderDocs } from "../framework/markup";
import { marksAfterLineStarts, withoutMarks } from "./record";
import { problemsLaidOut } from "./problems";
import { headingId, renderMarkdown } from "../../lib/discord-markdown";
import {
	EMOJI,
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

/** Where an HTML piece goes in the markdown: TOKEN, its number, TOKEN_END. */
const TOKEN = "",
	TOKEN_END = "";
const TOKENS = new RegExp(`${TOKEN}(\\d+)${TOKEN_END}`, "g");
const BLOCK = "h2|ul|ol|blockquote|pre|div";
const BREAKS_AROUND_BLOCKS = new RegExp(
	`(?:<br>)+(?=<(?:${BLOCK})\\b)|(?<=</(?:${BLOCK})>)(?:<br>)+`,
	"g",
);

/** Docs text → the website, for one website build. */
export class SiteDocs {
	constructor(readonly docs: DocsRegistry) {}

	/** A docs page's title as plain text, with <required> [optional] placeholders. */
	plainTitle(text: DocsText): string {
		return plainBrackets(toPlain(this.docs, text));
	}

	/**
	 * Docs text as HTML, in one block a Markdown page keeps as it is: with the website's
	 * markers (html.ts finishText makes them HTML with the rest of the page).
	 */
	toSite(text: DocsText): string {
		const pieces: string[] = [];
		const html = (h: string): TextNode => {
			pieces.push(h);
			return str(TOKEN + (pieces.length - 1) + TOKEN_END);
		};
		const markdown = renderDocs(bindCalls(text, this.helpers(html)));
		const drawn = renderMarkdown(marksAfterLineStarts(markdown), {
			// every heading the same size under the page's title, with an id to link to
			heading: (_level, inner, written) =>
				`<h2 id="${escapeHtml(headingId(withoutMarks(written.replace(TOKENS, ""))))}">${inner}</h2>`,
			// the website's own pages open in place
			newTab: (url) => !url.startsWith("/"),
		})
			.replace(TOKENS, (_, n: string) => pieces[Number(n)] ?? "")
			// a blank line next to a heading, list or quote: the page's spacing is enough
			.replace(BREAKS_AROUND_BLOCKS, "");
		// one line: a blank line would end the HTML block in the Markdown page
		return `<div class="ip-docs">${problemsLaidOut(drawn).replace(/\n/g, "&#10;")}</div>`;
	}

	/** Docs text as a command's text (a usage line, an example), for command(). */
	commandText(text: DocsText): string {
		return renderDocs(
			bindCalls(
				text,
				this.helpers((h) => str(h)),
			),
		)
			.replace(/\s+/g, " ")
			.trim();
	}

	/** A command reference, both forms (html.ts commandHtml). */
	command(textCommand: string, href?: string): string {
		return commandHtml(this.docs, textCommand, href);
	}

	/** A link to a page, its title the text (a link Discord's markdown doesn't draw: it isn't to a whole URL). */
	private pageLink(docsPath: string): string {
		const page = this.docs.page(docsPath);
		const title = page ? this.plainTitle(page.summaries.title) : docsPath;
		return `<a href="${escapeHtml(siteUrl(docsPath))}">${escapeHtml(title)}</a>`;
	}

	/** A page's line in a list: its title linked (a command's usage), and its summary. */
	private summaryLine(
		docsPath: string,
		html: (h: string) => TextNode,
	): TextNode {
		const page = this.docs.page(docsPath);
		// a missing page fails the build first (DocsRegistry.check)
		if (!page) return str("- " + docsPath);
		// an error page's title is the error itself
		if (page.overview) return docsSeq("- ", html(this.pageLink(docsPath)));
		const usage = this.docs.commandAt(docsPath)?.page?.usage;
		const head =
			usage !== undefined
				? html(this.command(this.commandText(usage), docsPath))
				: html(this.pageLink(docsPath));
		return docsSeq(
			"- ",
			head,
			" — ",
			bindCalls(page.summaries.description, this.helpers(html)),
		);
	}

	/** The website's helpers; `html` puts an HTML piece in the markdown. */
	private helpers(html: (h: string) => TextNode): Helpers {
		const docs = this.docs;
		const said = docs.t.framework.render;
		return (fn, args) => {
			const a = args[0] ?? "";
			switch (fn) {
				case "Command":
					return html(this.command(a, args[1]));
				case "Slash": {
					// a slash command in code style, linked to its page if it has one
					const words = slashPathWords(a)?.join(" ") ?? a;
					const code = `<code>/${escapeHtml(words)}</code>`;
					const page = slashDocsPath(docs, words);
					return html(
						page === undefined
							? code
							: `<a href="${escapeHtml(siteUrl(page))}">${code}</a>`,
					);
				}
				// a web page names the bot; a mention chip is how Discord draws a ping
				case "Interpunct":
					return str("inter·punct");
				case "Optional":
					return str(OPT + a + OPT_END);
				case "Required":
					return str(RQ + a + RQ_END);
				// what a member types
				case "Example":
					return html(this.command(a));
				case "Mention":
					return str(MENTION + a + MENTION_END);
				case "Emoji":
					return str((isDocsEmoji(a) && EMOJI[a]) || "");
				// as help in Discord shows it
				case "Screenshot":
					return said.screenshotLink(encodeURI(a)).node;
				case "LinkDocs":
					return html(this.pageLink(a));
				case "CmdSummary": {
					const docsPath = docs.commandPath(a.toLowerCase());
					return docsPath === undefined
						? str("")
						: this.summaryLine(docsPath, html);
				}
				case "LinkSummary":
					return this.summaryLine(a, html);
			}
		};
	}
}
