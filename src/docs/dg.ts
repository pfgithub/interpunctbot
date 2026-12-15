import assert from "assert";
import { escapeDocsText as safe } from "../bot/framework/markup";
import { parseDG } from "./parse-dg";
import {
	permissionText,
	slashFormOfPlain,
	slashFormOfTextCommand,
} from "./slashforms";
import { nullProto } from "../lib/safekeys";
import { env } from "../env";
import { commandDocsPath, docsURL, globalDocs } from "./registry";
import { slashMentionMarkdown, slashPathWords } from "../bot/slash-mentions";
import { emoji as botEmoji } from "../bot/app-emojis";

// Docs text has no zero-width space in "everyone" and "here": every message the bot sends
// lists who it may ping in allowed_mentions (src/bot/framework/message.ts wireMentions),
// so "@everyone" in a docs page can't notify anyone, and the website and top.gg text
// are never sent to Discord.

const FAILURE = botEmoji("error");

/** How a page is shown in Discord: in the syntax of the form help was asked in. */
export type DiscordOpts = {
	/** asked with a slash command: commands show their slash form where they have one */
	slash: boolean;
	/** the server's prefix, for text commands ("" in DMs) */
	prefix: string;
	/** the bot's mention */
	atme: string;
};

/** The emojis {Emoji|name} can show: the bot's own, and sub10, a server's emoji in examples. */
const emoji: { [key: string]: () => string } = nullProto({
	success: () => botEmoji("success"),
	failure: () => botEmoji("error"),
	warning: () => botEmoji("warning"),
	sub10: () => "<:sub10:443555771972845568>",
});

let globalSummaryDepth = 0;

const inlineOrBlockQuote = (text: string) =>
	text.includes("\n")
		? "\n" +
			text
				.split("\n")
				.map((q) => "> " + q)
				.join("\n")
		: text;

type Arg = { raw: string; safe: string };
type Args = Arg[];
/** Argument `i`, which the command's `confirm` checked is there. */
function arg(args: Args, i: number): Arg {
	const a = args[i];
	if (!a) throw new Error(`dg: missing argument ${i}`);
	return a;
}
type DocsPage = NonNullable<(typeof globalDocs)[string]>;
type DGCommand = {
	confirm: (args: Args) => never | void;
	discord?: (args: Args, o: DiscordOpts) => string;
	md: (args: Args) => string;
};

/** A docs page's usage and description, as a list item. */
function usageLineDiscord(docs: DocsPage, o: DiscordOpts): string {
	return (
		"- " +
		dgToDiscord(docs.summaries.usage, o) +
		" — " +
		dgToDiscord(docs.summaries.description, o)
	);
}
function usageLineMD(docs: DocsPage): string {
	return (
		"- " +
		dgToMD(docs.summaries.usage) +
		" — " +
		"[" +
		dgToMD(docs.summaries.description) +
		"](" +
		"https://interpunct.info" +
		docs.path +
		")"
	);
}

const commandCmd = {
	confirm: (args) => {
		assert.ok(args.length >= 1 && args.length <= 2);
	},
	discord: (args, o) => {
		// help matches how it was asked for: /help shows the slash form where there is one
		const slash = o.slash ? slashFormOfPlain(arg(args, 0).raw) : undefined;
		if (slash) return "`" + slash.replace(/`/g, "'") + "`";
		const space = /[a-zA-Z]$/.exec(o.prefix) ? " " : "";
		return "`" + safe(o.prefix) + space + arg(args, 0).safe + "`";
	},
	md: (args) => {
		return "`ip!" + arg(args, 0).safe + "`";
	},
} satisfies DGCommand;

const emojiCmd = {
	confirm: (args) => {
		assert.equal(args.length, 1);
		if (!emoji[arg(args, 0).raw]) {
			throw new Error("Invalid emoji " + arg(args, 0).raw);
		}
	},
	discord: (args) => emoji[arg(args, 0).raw]?.() ?? ":err_no_emoji:",
	md: (args) => `:${arg(args, 0).safe}:`,
} satisfies DGCommand;

/** The docs page of the text command whose slash form is `/path`, if there is one. */
function slashDocsPath(path: string): string | undefined {
	const slash = "/" + path;
	for (const [text, form] of slashFormOfTextCommand)
		if (form === slash) return commandDocsPath(text);
	return undefined;
}

// {SlashMention|ticket welcome}: a slash command (top-level name and up to two more words,
// no options). Discord shows it as a clickable mention (plain code style while the
// command's id isn't known); the website as the command in code style, linked to its page.
const slashMentionCmd = {
	confirm: (args) => {
		assert.equal(args.length, 1);
		if (!slashPathWords(arg(args, 0).raw))
			throw new Error("not a slash command: " + arg(args, 0).raw);
	},
	discord: (args) => slashMentionMarkdown(arg(args, 0).raw),
	md: (args) => {
		const path = slashPathWords(arg(args, 0).raw)?.join(" ") ?? "";
		const page = slashDocsPath(path);
		const code = "`/" + safe(path) + "`";
		return page === undefined ? code : `[${code}](${docsURL(page)})`;
	},
} satisfies DGCommand;

const blockquoteCmd = {
	confirm: (args) => assert.equal(args.length, 1),
	md: (args) =>
		arg(args, 0)
			.safe.split("\n")
			.map((l) => "> " + l)
			.join("\n"),
} satisfies DGCommand;

const commands: { [cmd: string]: DGCommand } = nullProto({
	Heading: {
		confirm: (args) => {
			assert.equal(args.length, 1);
		},
		discord: (args) => {
			return `### ${arg(args, 0).safe}`;
		},
		md: (args) => `## ${arg(args, 0).safe}`,
	},
	// {List|first item|second item|…}: a bulleted list (one argument per item)
	List: {
		confirm: (args) => {
			assert.ok(args.length >= 1);
		},
		discord: (args) => args.map((a) => "- " + a.safe).join("\n"),
		md: (args) => args.map((a) => "- " + a.safe).join("\n"),
	},
	Title: {
		confirm: (args) => {
			assert.equal(args.length, 1);
		},
		discord: (args) => {
			return `## ${arg(args, 0).safe}`;
		},
		md: (args) => `# ${arg(args, 0).safe}`,
	},
	Command: commandCmd,
	SlashMention: slashMentionCmd,
	Interpunct: {
		confirm: (args) => {
			assert.equal(args.length, 0);
		},
		discord: (_, o) => o.atme,
		md: () => `@inter·punct`,
	},
	Perm: {
		confirm: (args) => {
			assert.equal(args.length, 2);
			// throws for a kind or name it has no words for
			permissionText(arg(args, 0).raw, arg(args, 1).raw);
		},
		discord: (args) => permissionText(arg(args, 0).raw, arg(args, 1).raw),
		md: (args) => permissionText(arg(args, 0).raw, arg(args, 1).raw),
	},
	Optional: {
		confirm: (args) => assert.equal(args.length, 1),
		md: (args) => "[" + arg(args, 0).safe + "]",
	},
	Required: {
		confirm: (args) => assert.equal(args.length, 1),
		md: (args) => "<" + arg(args, 0).safe + ">",
	},
	ExampleUserMessage: {
		confirm: (args) => assert.equal(args.length, 1),
		discord: (args, o) => {
			const slash = o.slash
				? slashFormOfPlain(arg(args, 0).raw)
				: undefined;
			if (slash) return `**you**: \`${slash.replace(/`/g, "'")}\``;
			return `**you**: ${inlineOrBlockQuote(safe(o.prefix) + arg(args, 0).safe)}`;
		},
		md: (args) =>
			`**you**: ${inlineOrBlockQuote("ip!" + arg(args, 0).safe)}`,
	},
	ExampleUserMessageNoPfx: {
		confirm: (args) => assert.equal(args.length, 1),
		md: (args) => `**you**: ${inlineOrBlockQuote(arg(args, 0).safe)}`,
	},
	ExampleBotMessage: {
		confirm: (args) => assert.equal(args.length, 1),
		md: (args) =>
			`**inter·punct** [BOT]: ${inlineOrBlockQuote(arg(args, 0).safe)}`,
	},
	Role: {
		confirm: (args) => assert.equal(args.length, 1),
		md: (args) => "@" + arg(args, 0).safe,
	},
	Channel: {
		confirm: (args) => assert.equal(args.length, 1),
		md: (args) => "#" + arg(args, 0).safe,
	},
	Duration: {
		confirm: () => {},
		md: () => "duration eg. 10h 5min",
	},
	Bold: {
		confirm: (args) => assert.equal(args.length, 1),
		md: (args) => "**" + (arg(args, 0).safe || "\u200B") + "**",
	},
	Reaction: {
		confirm: (args) => assert.equal(args.length, 2),
		discord: (args, o) =>
			"[" +
			emojiCmd.discord([arg(args, 0)]) +
			" " +
			arg(args, 1).safe +
			"] ",
		md: (args) =>
			"[" + emojiCmd.md([arg(args, 0)]) + " " + arg(args, 1).safe + "] ",
	},
	Atmention: {
		confirm: (args) => assert.equal(args.length, 1),
		md: (args) => "@" + arg(args, 0).safe,
	},
	Screenshot: {
		confirm: (args) => assert.equal(args.length, 1),
		discord: (args) => `screenshot: <${encodeURI(arg(args, 0).raw)}>`,
		md: (args) => `![screenshot](${encodeURI(arg(args, 0).raw)})`,
	},
	Emoji: emojiCmd,
	Code: {
		confirm: (args) => {
			assert.equal(args.length, 1);
		},
		md: (args) => "`" + (arg(args, 0).safe || "\u200B") + "`",
	},
	Blockquote: blockquoteCmd,
	CmdSummary: {
		confirm: (args) => {
			assert.equal(args.length, 1);
		},
		discord: (args, o) => {
			const docs = commandDocs(arg(args, 0).raw);
			if (!docs)
				return "- " + commandCmd.discord(args, o) + " — Error :(";
			return usageLineDiscord(docs, o);
		},
		md: (args) => {
			const docs = commandDocs(arg(args, 0).raw);
			if (!docs) return "- " + commandCmd.md(args) + " — Error :(";
			return usageLineMD(docs);
		},
	},
	UsageSummary: {
		confirm: (args) => {
			assert.equal(args.length, 1);
		},
		discord: (args, o) => {
			const docs = globalDocs[arg(args, 0).raw];
			if (!docs) return "- " + arg(args, 0).safe + " — Error :(";
			return usageLineDiscord(docs, o);
		},
		md: (args) => {
			const docs = globalDocs[arg(args, 0).raw];
			if (!docs) return "- " + arg(args, 0).safe + " — Error :(";
			return usageLineMD(docs);
		},
	},
	LinkSummary: {
		confirm: (args) => {
			assert.equal(args.length, 1);
		},
		discord: (args, o) => {
			const docs = globalDocs[arg(args, 0).raw];
			if (!docs) return "- " + arg(args, 0).safe + " — Error :(";
			return (
				"- " +
				dgToDiscord(docs.summaries.title, o) +
				": " +
				commandCmd.discord(
					[
						{
							safe:
								docs.path.split("/")[1] === "help"
									? safe(
											docs.path
												.slice(1)
												.split("/")
												.join(" "),
										)
									: "help " + safe(docs.path),
							raw:
								docs.path.split("/")[1] === "help"
									? docs.path.slice(1).split("/").join(" ")
									: "help " + docs.path,
						},
					],
					o,
				) +
				" — " +
				dgToDiscord(docs.summaries.description, o)
			);
		},
		md: (args) => {
			const pageURL = arg(args, 0).raw;
			const docs = globalDocs[pageURL];
			if (!docs) return "- " + arg(args, 0).safe + " — Error :(";
			if (globalSummaryDepth >= 1)
				return (
					"- [" +
					dgToMD(docs.summaries.title) +
					"](https://interpunct.info" +
					docs.path +
					"): " +
					dgToMD(docs.summaries.description) +
					"\n"
				);
			globalSummaryDepth++;
			const result =
				blockquoteCmd.md([{ raw: "no", safe: dgToMD(docs.body) }]) +
				"\n";
			globalSummaryDepth--;
			return result;
		},
	},
	LinkDocs: {
		confirm: (args) => {
			assert.equal(args.length, 1);
		},
		discord: (args, o) => {
			const docs = globalDocs[arg(args, 0).raw];
			if (!docs) return "- " + arg(args, 0).safe + " — Error :(";
			return commandCmd.discord(
				[
					{
						safe:
							docs.path.split("/")[1] === "help"
								? safe(docs.path.slice(1).split("/").join(" "))
								: "help " + safe(docs.path),
						raw:
							docs.path.split("/")[1] === "help"
								? docs.path.slice(1).split("/").join(" ")
								: "help " + docs.path,
					},
				],
				o,
			);
		},
		md: (args) => {
			const docs = globalDocs[arg(args, 0).raw];
			if (!docs) return "Error :(";

			return `[${dgToMD(docs.summaries.title)}](https://interpunct.info${
				docs.path
			})`;
		},
	},
	Enum: {
		confirm: (args) => assert.ok(args.length > 0),
		md: (args) => args.map((a) => a.safe).join("|"),
	},
	Divider: {
		confirm: (args) => assert.equal(args.length, 1),
		md: (args) => "--- " + arg(args, 0).safe + " ---",
	},
	Link: {
		confirm: (args) => {
			assert.ok(args.length === 1 || args.length === 2);
		},
		discord: (args) => "<" + encodeURI(arg(args, 0).raw) + ">",
		md: (args) =>
			"[" +
			(args[1]?.safe || arg(args, 0).safe) +
			"](" +
			encodeURI(arg(args, 0).safe) +
			")",
	},
	Nothing: {
		confirm: (args) => assert.equal(args.length, 0),
		md: () => "",
	},
	Comment: {
		confirm: () => {},
		md: () => "",
	},
});
/** A command's docs page (every framework command's path has one). */
const commandDocs = (name: string): DocsPage | undefined => {
	const path = commandDocsPath(name);
	return path === undefined ? undefined : globalDocs[path];
};

export function confirmDocs(text: string): void {
	parseDG(text, (fn, args) => {
		if (!fn) return "[[ConfirmClean]]";
		const cmd = commands[fn];
		if (!cmd) {
			throw new Error("dg function {" + fn + "} not found");
		}
		cmd.confirm(args);
		return "[[Confirm{" + fn + "}]]";
	});
}

/**
 * Outside production: checks every registered page's markup (confirmDocs), so a page with
 * an unknown function or wrong arguments stops the bot at startup. Run before docs
 * registration closes.
 */
export function confirmAllDocs(): void {
	if (env.production) return;
	for (const page of Object.values(globalDocs)) {
		if (!page) continue;
		confirmDocs(page.body);
		if (page.more !== undefined) confirmDocs(page.more);
		confirmDocs(page.summaries.title);
		confirmDocs(page.summaries.usage);
		confirmDocs(page.summaries.description);
	}
}

export function dgToDiscord(text: string, o: DiscordOpts): string {
	const res = parseDG(text, (fn, args) => {
		if (!fn) return safe(arg(args, 0).raw);
		const cmd = commands[fn];
		if (!cmd) {
			return "Uh oh! " + FAILURE;
		}
		if (!cmd.discord) return cmd.md(args);
		return cmd.discord(args, o);
	});
	return res.safe.replace(/\n\n+/g, "\n\n");
}

export function dgToMD(text: string): string {
	const res = parseDG(text, (fn, args) => {
		if (!fn) return safe(arg(args, 0).raw);
		const cmd = commands[fn];
		if (!cmd) {
			return "Uh oh! " + FAILURE;
		}
		return cmd.md(args);
	});
	return res.safe.replace(/\n\n+/g, "\n\n");
}

/**
 * Plain text, for places that show no Markdown (slash command and option descriptions).
 * `command` formats a `{Command|…}` reference, e.g. as the slash form when there is one.
 */
export function dgToPlain(
	text: string,
	command: (textCommand: string) => string,
): string {
	const res = parseDG(text, (fn, args) => {
		const a = (i: number) => args[i]?.raw ?? "";
		switch (fn) {
			case "":
				return a(0);
			case "Command":
			case "CmdSummary":
				return command(a(0));
			case "SlashMention":
				return "/" + (slashPathWords(a(0))?.join(" ") ?? a(0));
			case "Interpunct":
				return "inter·punct";
			case "Optional":
				return "[" + a(0) + "]";
			case "Required":
				return "<" + a(0) + ">";
			case "Link":
				return args[1] ? a(1) : a(0);
			case "LinkDocs":
			case "LinkSummary":
				return globalDocs[a(0)]?.summaries.title ?? a(0);
			case "List":
				return args.map((x) => x.raw).join("; ");
			case "Perm":
				return permissionText(a(0), a(1));
			case "Emoji":
			case "Nothing":
			case "Comment":
				return "";
			case "Duration":
				return "duration, e.g. 10h 5min";
			case "Atmention":
			case "Role":
				return "@" + a(0);
			case "Channel":
				return "#" + a(0);
			default:
				return args.map((x) => x.raw).join(" ");
		}
	});
	return res.raw.replace(/\s+/g, " ").trim();
}

/** A docs description as plain text for Discord's slash UI, which shows no Markdown. */
export function slashPlainText(dg: string): string {
	const text = dgToPlain(
		dg,
		(cmd) => slashFormOfTextCommand.get(cmd.toLowerCase()) ?? "ip!" + cmd,
	);
	// too long for Discord's 100 characters: the first sentence is the summary
	const sentence = /^.+?[.!?](?=\s)/.exec(text)?.[0];
	if (text.length > 100 && sentence && sentence.length <= 100)
		return sentence;
	return text;
}
