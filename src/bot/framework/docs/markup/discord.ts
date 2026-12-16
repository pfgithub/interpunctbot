// Docs markup → Discord (help in Discord: markupToDiscord) and → Markdown for the outside
// world (markupToMarkdown: top.gg's text). The website has its own renderer (site/markup.ts).

import { escapeDocsText as safe } from "../../markup";
import { typedCommand } from "../../naming";
import { slashCommandLink, slashFormText } from "../slash-forms";
import { nullProto } from "../../../../lib/safekeys";
import { docsUrl, type RegisteredPage, type DocsRegistry } from "../registry";
import { slashMentionMarkdown, slashPathWords } from "../../slash-mentions";
import { emoji as botEmoji } from "../../app-emojis";
import { renderMarkup, type MarkupArg } from "./parse";
import {
	callRenderer,
	isDocsEmoji,
	type DocsEmoji,
	type Renderers,
} from "./functions";
import { plainOf } from "../../i18n";

// Docs text has no zero-width space in "everyone" and "here": every message the bot sends
// lists who it may ping in allowed_mentions (src/bot/framework/message.ts wireMentions),
// so "@everyone" in a docs page can't notify anyone, and the website and top.gg text
// are never sent to Discord.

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

const inlineOrBlockQuote = (text: string) =>
	text.includes("\n")
		? "\n" +
			text
				.split("\n")
				.map((q) => "> " + q)
				.join("\n")
		: text;

/** Argument `i`, which confirmMarkup checked is there. */
function arg(args: MarkupArg[], i: number): MarkupArg {
	const a = args[i];
	if (!a) throw new Error(`docs markup: missing argument ${i}`);
	return a;
}
/** A command's page and its usage line. */
type CommandPageSummary = RegisteredPage & {
	summaries: { usage: string };
};

/** A command's docs page (every framework command's path has one). */
const commandDocs = (
	docs: DocsRegistry,
	name: string,
): CommandPageSummary | undefined => {
	const path = docs.commandPath(name);
	const page = path === undefined ? undefined : docs.page(path);
	return page?.summaries.usage === undefined
		? undefined
		: (page as CommandPageSummary);
};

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

const blockquote = (text: string) =>
	text
		.split("\n")
		.map((l) => "> " + l)
		.join("\n");

/**
 * Markdown's renderers: `ip!` commands, links to the website. `depth`: how many
 * {LinkSummary} pages this text is inside (one level shows the page, deeper a link).
 */
function markdown(docs: DocsRegistry, depth = 0): Renderers {
	const toMarkdown = (markup: string) =>
		render(docs, markup, markdown(docs, depth));
	const said = docs.t.framework.render;
	const renderers: Renderers = {
		Heading: (args) => `## ${arg(args, 0).safe}`,
		List: (args) => args.map((a) => "- " + a.safe).join("\n"),
		Title: (args) => `# ${arg(args, 0).safe}`,
		Command: (args) => "`ip!" + arg(args, 0).safe + "`",
		// the website: the command in code style, linked to its page
		SlashMention: (args) => {
			const words = slashPathWords(arg(args, 0).raw)?.join(" ") ?? "";
			return slashCommandLink(docs, words, safe(words), docsUrl);
		},
		Interpunct: () => `@inter·punct`,
		Optional: (args) => "[" + arg(args, 0).safe + "]",
		Required: (args) => "<" + arg(args, 0).safe + ">",
		ExampleUserMessage: (args) =>
			plainOf(said.you(inlineOrBlockQuote("ip!" + arg(args, 0).safe))),
		Role: (args) => "@" + arg(args, 0).safe,
		Channel: (args) => "#" + arg(args, 0).safe,
		Duration: () => plainOf(said.duration),
		Bold: (args) => "**" + (arg(args, 0).safe || "​") + "**",
		Atmention: (args) => "@" + arg(args, 0).safe,
		Screenshot: (args) =>
			plainOf(said.screenshotImage(encodeURI(arg(args, 0).raw))),
		Emoji: (args) => `:${arg(args, 0).safe}:`,
		Code: (args) => "`" + (arg(args, 0).safe || "​") + "`",
		Blockquote: (args) => blockquote(arg(args, 0).safe),
		CmdSummary: (args) => {
			const page = commandDocs(docs, arg(args, 0).raw);
			if (!page)
				return (
					"- " +
					renderers.Command(args) +
					" — " +
					plainOf(said.noHelpPage)
				);
			return usageLineMarkdown(docs, page, depth);
		},
		LinkSummary: (args) => {
			const page = docs.page(arg(args, 0).raw);
			if (!page)
				return (
					"- " + arg(args, 0).safe + " — " + plainOf(said.noHelpPage)
				);
			if (depth >= 1)
				return (
					"- [" +
					toMarkdown(page.summaries.title) +
					"](" +
					docsUrl(page.path) +
					"): " +
					toMarkdown(page.summaries.description) +
					"\n"
				);
			return (
				blockquote(render(docs, page.body, markdown(docs, depth + 1))) +
				"\n"
			);
		},
		LinkDocs: (args) => {
			const page = docs.page(arg(args, 0).raw);
			if (!page) return plainOf(said.noHelpPage);
			return `[${toMarkdown(page.summaries.title)}](${docsUrl(page.path)})`;
		},
		Link: (args) =>
			"[" +
			(args[1]?.safe || arg(args, 0).safe) +
			"](" +
			encodeURI(arg(args, 0).raw) +
			")",
		Nothing: () => "",
	};
	return renderers;
}

/** A docs page's usage and description, as a list item. */
function usageLineMarkdown(
	docs: DocsRegistry,
	page: CommandPageSummary,
	depth: number,
): string {
	const toMarkdown = (markup: string) =>
		render(docs, markup, markdown(docs, depth));
	return (
		"- " +
		toMarkdown(page.summaries.usage) +
		" — " +
		"[" +
		toMarkdown(page.summaries.description) +
		"](" +
		docsUrl(page.path) +
		")"
	);
}
function usageLineDiscord(
	docs: DocsRegistry,
	page: CommandPageSummary,
	o: DiscordOpts,
): string {
	return (
		"- " +
		markupToDiscord(docs, page.summaries.usage, o) +
		" — " +
		markupToDiscord(docs, page.summaries.description, o)
	);
}

/** Discord's renderers: Markdown's, except where Discord shows something else. */
function discord(docs: DocsRegistry, o: DiscordOpts): Renderers {
	// help matches how it was asked for: /help shows the slash form where there is one
	const slashForm = (raw: string) =>
		o.slash ? slashFormText(docs, raw)?.replace(/`/g, "'") : undefined;
	const typed = (safeText: string) => typedCommand(safe(o.prefix), safeText);
	/** A command in code style: `raw` as typed, `safeText` escaped. */
	const command = (raw: string, safeText: string) =>
		"`" + (slashForm(raw) ?? typed(safeText)) + "`";
	const commandArg = (args: MarkupArg[]) =>
		command(arg(args, 0).raw, arg(args, 0).safe);
	const helpCommand = (docsPath: string) => {
		const help = helpCommandOf(docsPath);
		return command(help.raw, help.safe);
	};
	const toDiscord = (markup: string) => markupToDiscord(docs, markup, o);
	const said = docs.t.framework.render;
	return {
		...markdown(docs),
		Heading: (args) => `### ${arg(args, 0).safe}`,
		Title: (args) => `## ${arg(args, 0).safe}`,
		Command: commandArg,
		SlashMention: (args) => slashMentionMarkdown(arg(args, 0).raw),
		Interpunct: () => o.botMention,
		ExampleUserMessage: (args) => {
			const slash = slashForm(arg(args, 0).raw);
			if (slash !== undefined)
				return plainOf(said.you("`" + slash + "`"));
			return plainOf(
				said.you(inlineOrBlockQuote(typed(arg(args, 0).safe))),
			);
		},
		Screenshot: (args) =>
			plainOf(said.screenshotLink(encodeURI(arg(args, 0).raw))),
		Emoji: (args) => emojiNamed(arg(args, 0).raw),
		CmdSummary: (args) => {
			const page = commandDocs(docs, arg(args, 0).raw);
			if (!page)
				return (
					"- " + commandArg(args) + " — " + plainOf(said.noHelpPage)
				);
			return usageLineDiscord(docs, page, o);
		},
		LinkSummary: (args) => {
			const page = docs.page(arg(args, 0).raw);
			if (!page)
				return (
					"- " + arg(args, 0).safe + " — " + plainOf(said.noHelpPage)
				);
			return (
				"- " +
				toDiscord(page.summaries.title) +
				": " +
				helpCommand(page.path) +
				" — " +
				toDiscord(page.summaries.description)
			);
		},
		LinkDocs: (args) => {
			const page = docs.page(arg(args, 0).raw);
			if (!page) return plainOf(said.noHelpPage);
			return helpCommand(page.path);
		},
		Link: (args) => "<" + encodeURI(arg(args, 0).raw) + ">",
	};
}

function render(
	docs: DocsRegistry,
	markup: string,
	renderers: Renderers,
): string {
	// a call to a function that doesn't exist (text the registry didn't confirm)
	const unknownFunction = () =>
		plainOf(docs.t.framework.render.unknownFunction(botEmoji("error")));
	const res = renderMarkup(markup, {
		text: (raw) => safe(raw),
		call: (fn, args) => callRenderer(renderers, fn, args, unknownFunction),
	});
	return res.safe.replace(/\n\n+/g, "\n\n");
}

/** Docs markup as help in Discord shows it. */
export function markupToDiscord(
	docs: DocsRegistry,
	markup: string,
	o: DiscordOpts,
): string {
	return render(docs, markup, discord(docs, o));
}

/** Docs markup as Markdown (`ip!` commands, links to the website). */
export function markupToMarkdown(docs: DocsRegistry, markup: string): string {
	return render(docs, markup, markdown(docs));
}
