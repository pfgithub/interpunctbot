// Docs markup → Discord (help in Discord: markupToDiscord) and → Markdown for the outside
// world (markupToMarkdown: top.gg and the website's summaries).

import { escapeDocsText as safe } from "../../bot/framework/markup";
import { slashFormOfPlain, slashFormOfTextCommand } from "../slash-forms";
import { nullProto } from "../../lib/safekeys";
import { commandDocsPath, docsURL, globalDocs } from "../registry";
import { slashMentionMarkdown, slashPathWords } from "../../bot/slash-mentions";
import { emoji as botEmoji } from "../../bot/app-emojis";
import { permissionText } from "../slash-forms";
import { renderMarkup, type MarkupArg } from "./parse";
import { DOCS_EMOJIS, type Renderers } from "./functions";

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
	atme: string;
};

/** What {Emoji|name} shows in Discord. */
const emoji: { [key in (typeof DOCS_EMOJIS)[number]]: () => string } =
	nullProto({
		success: () => botEmoji("success"),
		failure: () => botEmoji("error"),
		warning: () => botEmoji("warning"),
		sub10: () => "<:sub10:443555771972845568>",
	});
const emojiNamed = (name: string) =>
	(DOCS_EMOJIS as readonly string[]).includes(name)
		? emoji[name as (typeof DOCS_EMOJIS)[number]]()
		: ":err_no_emoji:";

/** What a call to a function that doesn't exist shows (text the registry didn't confirm). */
const unknownFunction = () => "Uh oh! " + botEmoji("error");

let summaryDepth = 0;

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
type DocsPage = NonNullable<(typeof globalDocs)[string]>;

/** A command's docs page (every framework command's path has one). */
const commandDocs = (name: string): DocsPage | undefined => {
	const path = commandDocsPath(name);
	return path === undefined ? undefined : globalDocs[path];
};

/** The docs page of the text command whose slash form is `/path`, if there is one. */
export function slashDocsPath(path: string): string | undefined {
	const slash = "/" + path;
	for (const [text, form] of slashFormOfTextCommand)
		if (form === slash) return commandDocsPath(text);
	return undefined;
}

/** `help <page>` for a docs page: `/help/ticket/welcome` is `help ticket welcome`. */
function helpCommandOf(docsPath: string): MarkupArg {
	const words =
		docsPath.split("/")[1] === "help"
			? docsPath.slice(1).split("/").join(" ")
			: undefined;
	return words !== undefined
		? { safe: safe(words), raw: words }
		: { safe: "help " + safe(docsPath), raw: "help " + docsPath };
}

const markdown: Renderers = {
	Heading: (args) => `## ${arg(args, 0).safe}`,
	List: (args) => args.map((a) => "- " + a.safe).join("\n"),
	Title: (args) => `# ${arg(args, 0).safe}`,
	Command: (args) => "`ip!" + arg(args, 0).safe + "`",
	// the website: the command in code style, linked to its page
	SlashMention: (args) => {
		const path = slashPathWords(arg(args, 0).raw)?.join(" ") ?? "";
		const page = slashDocsPath(path);
		const code = "`/" + safe(path) + "`";
		return page === undefined ? code : `[${code}](${docsURL(page)})`;
	},
	Interpunct: () => `@inter·punct`,
	Perm: (args) => permissionText(arg(args, 0).raw, arg(args, 1).raw),
	Optional: (args) => "[" + arg(args, 0).safe + "]",
	Required: (args) => "<" + arg(args, 0).safe + ">",
	ExampleUserMessage: (args) =>
		`**you**: ${inlineOrBlockQuote("ip!" + arg(args, 0).safe)}`,
	ExampleUserMessageNoPfx: (args) =>
		`**you**: ${inlineOrBlockQuote(arg(args, 0).safe)}`,
	ExampleBotMessage: (args) =>
		`**inter·punct** [BOT]: ${inlineOrBlockQuote(arg(args, 0).safe)}`,
	Role: (args) => "@" + arg(args, 0).safe,
	Channel: (args) => "#" + arg(args, 0).safe,
	Duration: () => "duration eg. 10h 5min",
	Bold: (args) => "**" + (arg(args, 0).safe || "​") + "**",
	Atmention: (args) => "@" + arg(args, 0).safe,
	Screenshot: (args) => `![screenshot](${encodeURI(arg(args, 0).raw)})`,
	Emoji: (args) => `:${arg(args, 0).safe}:`,
	Code: (args) => "`" + (arg(args, 0).safe || "​") + "`",
	Blockquote: (args) =>
		arg(args, 0)
			.safe.split("\n")
			.map((l) => "> " + l)
			.join("\n"),
	CmdSummary: (args) => {
		const docs = commandDocs(arg(args, 0).raw);
		if (!docs) return "- " + markdown.Command(args) + " — (no help page)";
		return usageLineMarkdown(docs);
	},
	LinkSummary: (args) => {
		const docs = globalDocs[arg(args, 0).raw];
		if (!docs) return "- " + arg(args, 0).safe + " — (no help page)";
		if (summaryDepth >= 1)
			return (
				"- [" +
				markupToMarkdown(docs.summaries.title) +
				"](https://interpunct.info" +
				docs.path +
				"): " +
				markupToMarkdown(docs.summaries.description) +
				"\n"
			);
		summaryDepth++;
		const result =
			markdown.Blockquote([
				{ raw: "no", safe: markupToMarkdown(docs.body) },
			]) + "\n";
		summaryDepth--;
		return result;
	},
	LinkDocs: (args) => {
		const docs = globalDocs[arg(args, 0).raw];
		if (!docs) return "(no help page)";
		return `[${markupToMarkdown(docs.summaries.title)}](https://interpunct.info${docs.path})`;
	},
	Link: (args) =>
		"[" +
		(args[1]?.safe || arg(args, 0).safe) +
		"](" +
		encodeURI(arg(args, 0).safe) +
		")",
	Nothing: () => "",
};

/** A docs page's usage and description, as a list item. */
function usageLineMarkdown(docs: DocsPage): string {
	return (
		"- " +
		markupToMarkdown(docs.summaries.usage) +
		" — " +
		"[" +
		markupToMarkdown(docs.summaries.description) +
		"](" +
		"https://interpunct.info" +
		docs.path +
		")"
	);
}
function usageLineDiscord(docs: DocsPage, o: DiscordOpts): string {
	return (
		"- " +
		markupToDiscord(docs.summaries.usage, o) +
		" — " +
		markupToDiscord(docs.summaries.description, o)
	);
}

/** Discord's renderers: Markdown's, except where Discord shows something else. */
function discord(o: DiscordOpts): Renderers {
	const command = (args: MarkupArg[]) => {
		// help matches how it was asked for: /help shows the slash form where there is one
		const slash = o.slash ? slashFormOfPlain(arg(args, 0).raw) : undefined;
		if (slash) return "`" + slash.replace(/`/g, "'") + "`";
		const space = /[a-zA-Z]$/.exec(o.prefix) ? " " : "";
		return "`" + safe(o.prefix) + space + arg(args, 0).safe + "`";
	};
	return {
		...markdown,
		Heading: (args) => `### ${arg(args, 0).safe}`,
		Title: (args) => `## ${arg(args, 0).safe}`,
		Command: command,
		SlashMention: (args) => slashMentionMarkdown(arg(args, 0).raw),
		Interpunct: () => o.atme,
		ExampleUserMessage: (args) => {
			const slash = o.slash
				? slashFormOfPlain(arg(args, 0).raw)
				: undefined;
			if (slash) return `**you**: \`${slash.replace(/`/g, "'")}\``;
			return `**you**: ${inlineOrBlockQuote(safe(o.prefix) + arg(args, 0).safe)}`;
		},
		Screenshot: (args) => `screenshot: <${encodeURI(arg(args, 0).raw)}>`,
		Emoji: (args) => emojiNamed(arg(args, 0).raw),
		CmdSummary: (args) => {
			const docs = commandDocs(arg(args, 0).raw);
			if (!docs) return "- " + command(args) + " — (no help page)";
			return usageLineDiscord(docs, o);
		},
		LinkSummary: (args) => {
			const docs = globalDocs[arg(args, 0).raw];
			if (!docs) return "- " + arg(args, 0).safe + " — (no help page)";
			return (
				"- " +
				markupToDiscord(docs.summaries.title, o) +
				": " +
				command([helpCommandOf(docs.path)]) +
				" — " +
				markupToDiscord(docs.summaries.description, o)
			);
		},
		LinkDocs: (args) => {
			const docs = globalDocs[arg(args, 0).raw];
			if (!docs) return "- " + arg(args, 0).safe + " — (no help page)";
			return command([helpCommandOf(docs.path)]);
		},
		Link: (args) => "<" + encodeURI(arg(args, 0).raw) + ">",
	};
}

function render(markup: string, renderers: Renderers): string {
	const res = renderMarkup(markup, {
		text: (raw) => safe(raw),
		call: (fn, args) =>
			Object.hasOwn(renderers, fn)
				? renderers[fn as keyof Renderers](args)
				: unknownFunction(),
	});
	return res.safe.replace(/\n\n+/g, "\n\n");
}

/** Docs markup as help in Discord shows it. */
export function markupToDiscord(markup: string, o: DiscordOpts): string {
	return render(markup, discord(o));
}

/** Docs markup as Markdown (`ip!` commands, links to the website). */
export function markupToMarkdown(markup: string): string {
	return render(markup, markdown);
}
