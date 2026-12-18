// What the helpers a docs text calls ({Command|purge}, {Interpunct}: text-tree.ts HELPERS)
// show in each place: help in Discord (toDiscord), Markdown for the outside world
// (toMarkdown: top.gg's text) and plain text (toPlain: slash descriptions, titles in
// lists). The website has its own (src/bot/site/markup.ts). A docs text (docs/text.ts) is
// Discord markdown with these calls in it; each place binds the calls (text-tree.ts
// bindCalls) and keeps the rest as written.

import { escapeDocsText as safe, renderDocs, renderNode } from "../markup";
import { typedCommand } from "../naming";
import { slashCommandLink, slashFormText } from "./slash-forms";
import { nullProto } from "../../../lib/safekeys";
import { markdownToPlain } from "../../../lib/discord-markdown";
import { MAX_SLASH_DESCRIPTION } from "../limits";
import { docsUrl, type DocsRegistry, type RegisteredPage } from "./registry";
import { slashMentionMarkdown, slashPathWords } from "../slash-mentions";
import { emoji as botEmoji } from "../app-emojis";
import { docsSeq, isDocsEmoji, type DocsEmoji, type DocsText } from "./text";
import {
	bindCalls,
	str,
	type CallArg,
	type Helper,
	type TextNode,
} from "../text-tree";

// Docs text has no zero-width space in "everyone" and "here": every message the bot sends
// lists who it may ping in allowed_mentions (src/bot/framework/message.ts wireMentions),
// so "@everyone" in a docs page can't notify anyone, and the website and top.gg text
// are never sent to Discord.

/** What a place makes of each call: its result, from its arguments' text. */
export type Helpers = (
	fn: Helper,
	args: readonly string[],
	bindArg: (arg: CallArg) => TextNode,
) => TextNode;

/** How a page is shown in Discord: in the syntax of the form help was asked in. */
export type DiscordOpts = {
	/** asked with a slash command: commands show their slash form where they have one */
	slash: boolean;
	/** the server's prefix, for text commands ("" in DMs) */
	prefix: string;
	/** the bot's mention */
	botMention: string;
};

/** What {Emoji|name} shows in Discord. */
const emoji: Record<DocsEmoji, () => string> = nullProto({
	success: () => botEmoji("success"),
	failure: () => botEmoji("error"),
	warning: () => botEmoji("warning"),
	sub10: () => "<:sub10:443555771972845568>",
});
const emojiNamed = (name: string) =>
	isDocsEmoji(name) ? emoji[name]() : ":err_no_emoji:";

/** A command's page and its usage line. */
type CommandPageSummary = RegisteredPage & {
	summaries: { usage: DocsText };
};

/**
 * The page a docs text links to. Docs that link to a missing page stop the bot at startup
 * outside production and the website build (DocsRegistry.check), so it is there.
 */
function pageAt(docs: DocsRegistry, path: string): RegisteredPage {
	const page = docs.page(path);
	if (!page) throw new Error("docs link to a missing page " + path);
	return page;
}

/** The docs page of the command a docs text summarises (DocsRegistry.check, as pageAt). */
function commandDocs(docs: DocsRegistry, name: string): CommandPageSummary {
	const path = docs.commandPath(name);
	const page = path === undefined ? undefined : docs.page(path);
	if (page?.summaries.usage === undefined)
		throw new Error("docs summarise a command with no page " + name);
	return page as CommandPageSummary;
}

/**
 * `help <page>` for a docs page, as typed (`raw`) and escaped (`safe`):
 * `/help/ticket/welcome` is `help ticket welcome`.
 */
function helpCommandOf(docsPath: string): { raw: string; safe: string } {
	const words =
		docsPath.split("/")[1] === "help"
			? docsPath.slice(1).split("/").join(" ")
			: undefined;
	return words !== undefined
		? { safe: safe(words), raw: words }
		: { safe: "help " + safe(docsPath), raw: "help " + docsPath };
}

const inlineOrBlockQuote = (text: string) =>
	text.includes("\n")
		? "\n" +
			text
				.split("\n")
				.map((q) => "> " + q)
				.join("\n")
		: text;

const blockquote = (text: string) =>
	text
		.split("\n")
		.map((l) => "> " + l)
		.join("\n");

const first = (args: readonly string[]) => args[0] ?? "";

/**
 * Markdown's helpers: `ip!` commands, links to the website. `depth`: how many
 * {LinkSummary} pages this text is inside (one level shows the page, deeper a link).
 */
function markdownHelpers(docs: DocsRegistry, depth = 0): Helpers {
	const bind = (text: DocsText) =>
		bindCalls(text, markdownHelpers(docs, depth));
	const said = docs.t.framework.render;
	const helpers: Helpers = (fn, args) => {
		const a = first(args);
		switch (fn) {
			case "Command":
				return str("`ip!" + a + "`");
			// the website: the command in code style, linked to its page
			case "Slash": {
				const words = slashPathWords(a)?.join(" ") ?? "";
				return str(slashCommandLink(docs, words, words, docsUrl));
			}
			case "Interpunct":
				return str("@inter·punct");
			case "Optional":
				return str("[" + a + "]");
			case "Required":
				return str("<" + a + ">");
			case "Example":
				return said.you(inlineOrBlockQuote("ip!" + a)).node;
			case "Mention":
				return str(a);
			case "Screenshot":
				return said.screenshotLink(encodeURI(a)).node;
			case "Emoji":
				return str(`:${a}:`);
			case "CmdSummary": {
				const page = commandDocs(docs, a);
				return docsSeq(
					"- ",
					bind(page.summaries.usage),
					" — [",
					bind(page.summaries.description),
					"](" + docsUrl(page.path) + ")",
				);
			}
			case "LinkSummary": {
				const page = pageAt(docs, a);
				// an error page's title is the error itself
				if (depth >= 1 && page.overview)
					return docsSeq(
						"- [",
						bind(page.overview),
						"](" + docsUrl(page.path) + ")\n",
					);
				if (depth >= 1)
					return docsSeq(
						"- [",
						bind(page.summaries.title),
						"](" + docsUrl(page.path) + "): ",
						bind(page.summaries.description),
						"\n",
					);
				const inner = renderDocs(
					bindCalls(page.body, markdownHelpers(docs, depth + 1)),
				);
				return str(blockquote(inner) + "\n");
			}
			case "LinkDocs": {
				const page = pageAt(docs, a);
				return docsSeq(
					"[",
					bind(page.summaries.title),
					"](" + docsUrl(page.path) + ")",
				);
			}
		}
	};
	return helpers;
}

/** Discord's helpers: Markdown's, except where Discord shows something else. */
function discordHelpers(docs: DocsRegistry, o: DiscordOpts): Helpers {
	// help matches how it was asked for: /help shows the slash form where there is one
	const slashForm = (raw: string) =>
		o.slash ? slashFormText(docs, raw)?.replace(/`/g, "'") : undefined;
	const typed = (text: string) => typedCommand(safe(o.prefix), text);
	/** A command in code style. */
	const command = (raw: string) => "`" + (slashForm(raw) ?? typed(raw)) + "`";
	const helpCommand = (docsPath: string) =>
		command(helpCommandOf(docsPath).raw);
	const bind = (text: DocsText) => bindCalls(text, discordHelpers(docs, o));
	const said = docs.t.framework.render;
	const markdown = markdownHelpers(docs);
	return (fn, args, bindArg) => {
		const a = first(args);
		switch (fn) {
			case "Command":
				return str(command(a));
			case "Slash":
				return str(slashMentionMarkdown(a));
			case "Interpunct":
				return str(o.botMention);
			case "Example": {
				const slash = slashForm(a);
				if (slash !== undefined)
					return said.you("`" + slash + "`").node;
				return said.you(inlineOrBlockQuote(typed(a))).node;
			}
			case "Emoji":
				return str(emojiNamed(a));
			case "CmdSummary": {
				const page = commandDocs(docs, a);
				return docsSeq(
					"- ",
					bind(page.summaries.usage),
					" — ",
					bind(page.summaries.description),
				);
			}
			case "LinkSummary": {
				const page = pageAt(docs, a);
				// an error page's title is the error itself
				if (page.overview)
					return docsSeq(
						"- ",
						bind(page.overview),
						" — " + helpCommand(page.path),
					);
				return docsSeq(
					"- ",
					bind(page.summaries.title),
					": " + helpCommand(page.path) + " — ",
					bind(page.summaries.description),
				);
			}
			case "LinkDocs": {
				const page = pageAt(docs, a);
				return str(helpCommand(page.path));
			}
			default:
				return markdown(fn, args, bindArg);
		}
	};
}

/** Plain text's helpers: `command` writes a command reference. */
function plainHelpers(
	docs: DocsRegistry,
	command: (textCommand: string) => string,
): Helpers {
	const title = (path: string) => {
		const page = docs.page(path);
		return page ? toPlainWith(docs, page.summaries.title, command) : path;
	};
	return (fn, args) => {
		const a = first(args);
		switch (fn) {
			case "Command":
			case "CmdSummary":
				return str(command(a));
			case "Slash":
				return str("/" + (slashPathWords(a)?.join(" ") ?? a));
			case "Interpunct":
				return str("inter·punct");
			case "Optional":
				return str("[" + a + "]");
			case "Required":
				return str("<" + a + ">");
			case "LinkDocs":
			case "LinkSummary":
				return str(title(a));
			case "Emoji":
				return str("");
			case "Mention":
			case "Screenshot":
			case "Example":
				return str(a);
		}
	};
}

/** A docs text as help in Discord shows it. */
export function toDiscord(
	docs: DocsRegistry,
	text: DocsText,
	o: DiscordOpts,
): TextNode {
	return bindCalls(text, discordHelpers(docs, o));
}

/** A docs text as Markdown (`ip!` commands, links to the website). */
export function toMarkdown(docs: DocsRegistry, text: DocsText): string {
	return renderDocs(bindCalls(text, markdownHelpers(docs)));
}

function toPlainWith(
	docs: DocsRegistry,
	text: DocsText,
	command: (textCommand: string) => string,
): string {
	// rendered as the framework renders what it sends (the tests' pseudo-locale marks it)
	return markdownToPlain(
		renderNode(bindCalls(text, plainHelpers(docs, command))),
	)
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * A docs text as plain text, on one line, as toPlain gives it, keeping its tree as its source
 * (the string review): commands in their slash form where they have one.
 */
export function toPlainNode(docs: DocsRegistry, text: DocsText): TextNode {
	const command = (cmd: string) => slashFormText(docs, cmd) ?? "ip!" + cmd;
	return {
		k: "rendered",
		node: bindCalls(text, plainHelpers(docs, command)),
		s: toPlainWith(docs, text, command),
	};
}

/**
 * A docs text as plain text, on one line. `command` writes a command reference; by
 * default its slash form where it has one.
 */
export function toPlain(
	docs: DocsRegistry,
	text: DocsText,
	command: (textCommand: string) => string = (cmd) =>
		slashFormText(docs, cmd) ?? "ip!" + cmd,
): string {
	return toPlainWith(docs, text, command);
}

/**
 * A docs text as plain text for Discord's slash UI, which shows no Markdown: cut to its
 * first sentence when it's longer than a description may be.
 */
export function slashPlainText(docs: DocsRegistry, text: DocsText): string {
	const plain = toPlain(docs, text);
	const sentence = /^.+?[.!?](?=\s)/.exec(plain)?.[0];
	if (
		plain.length > MAX_SLASH_DESCRIPTION &&
		sentence &&
		sentence.length <= MAX_SLASH_DESCRIPTION
	)
		return sentence;
	return plain;
}
