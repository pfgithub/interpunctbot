// A docs command reference ({Command|purge {Required|message count}}, an example's
// `purge 5`) in its slash form, for help in Discord (src/bot/framework/docs/helpers.ts: /help shows
// slash syntax) and the website (src/bot/site/). The reference's arguments are read with
// the command's own argument list and given to its slash options by name.

import { durationFromText } from "../duration";
import {
	longestLeadingWords,
	type DocsArg,
	type DocsCommand,
	type DocsRegistry,
} from "./registry";

/** A text command's slash form, its arguments given to the slash command's options. */
export type SlashForm = {
	/** "/ticket welcome" */
	command: string;
	/** an argument the command has no option for is joined to the one before */
	args: { name?: string; value: string }[];
};

/** How a renderer's text is read: its placeholders and the command's name. */
export type SlashFormReading = {
	/** splits the arguments (the website's text has markers for its placeholders) */
	tokens: RegExp;
	/** the command's name from the words (lower case) */
	name: (words: string) => string;
	/** an option's value from its argument */
	optionValue: (argument: string) => string;
};

const PLAIN: SlashFormReading = {
	tokens: /<[^>]*>|\[[^\]]*\]|\S+/g,
	name: (w) => w.toLowerCase(),
	optionValue: (a) => a,
};

/**
 * The slash command a reference names and its argument text: the longest leading words
 * that are the name of a command with a slash form.
 */
function slashCommandOf(
	docs: DocsRegistry,
	textCommand: string,
	name: (words: string) => string,
): { cmd: DocsCommand; argText: string } | undefined {
	const match = longestLeadingWords(textCommand, (words) =>
		docs.slashCommandNamed(name(words)),
	);
	return match && { cmd: match.found, argText: match.rest };
}

/** How many of `tokens` one argument takes in text: a time takes all its parts ("10 minutes"). */
function wordsOf(a: DocsArg, tokens: string[]): number {
	if (a.kind !== "duration") return 1;
	const r = durationFromText(tokens.join(" "));
	if (!("rest" in r)) return 1;
	const left = r.rest.split(/\s+/).filter(Boolean).length;
	return Math.max(1, tokens.length - left);
}

/**
 * The arguments' tokens, by argument in text order: one each, and the rest for the
 * argument that takes the rest of the message or is the last one.
 */
function splitArgs(cmd: DocsCommand, tokens: string[]): Map<string, string[]> {
	const out = new Map<string, string[]>();
	let i = 0;
	cmd.args.forEach((a, n) => {
		if (i >= tokens.length) return;
		const last = n === cmd.args.length - 1;
		const take =
			a.takesRest || last
				? tokens.length - i
				: wordsOf(a, tokens.slice(i));
		out.set(a.key, tokens.slice(i, i + take));
		i += take;
	});
	return out;
}

/**
 * "purge <message count> 5" (text form after the prefix) → `/purge` with `count` given
 * `<message count> 5`, or undefined if the command has no slash form.
 */
export function slashParts(
	docs: DocsRegistry,
	textCommand: string,
	reading: SlashFormReading = PLAIN,
): SlashForm | undefined {
	const found = slashCommandOf(docs, textCommand, reading.name);
	const slashPath = found?.cmd.slashPath;
	if (!found || !slashPath) return undefined;
	const { cmd, argText } = found;
	const tokens = argText.match(reading.tokens) ?? [];
	const values = splitArgs(cmd, tokens);
	const args: SlashForm["args"] = [];
	const joinToLast = (value: string) => {
		const last = args[args.length - 1];
		if (last) last.value += " " + value;
		else args.push({ value });
	};
	// a command without arguments shows the words after it as they are
	if (!cmd.args.length && tokens.length) joinToLast(tokens.join(" "));
	for (const a of cmd.args) {
		const [first, ...more] = values.get(a.key) ?? [];
		if (first === undefined) continue;
		// no option: joined to the option before, or shown alone
		if (a.textOnly) joinToLast([first, ...more].join(" "));
		else
			args.push({
				name: a.key,
				value: [reading.optionValue(first), ...more].join(" "),
			});
	}
	return { command: "/" + slashPath.join(" "), args };
}

/**
 * "purge <message count>" (text form after the prefix, arguments as <required> / [optional])
 * → "/purge count:<message count>", or undefined if the command has no slash form.
 */
export function slashFormText(
	docs: DocsRegistry,
	textCommand: string,
): string | undefined {
	const f = slashParts(docs, textCommand);
	return (
		f &&
		[
			f.command,
			...f.args.map((a) => (a.name ? a.name + ":" : "") + a.value),
		].join(" ")
	);
}

/** The docs page of the command whose slash words are `words`, if there is one. */
export function slashDocsPath(
	docs: DocsRegistry,
	words: string,
): string | undefined {
	const cmd = docs.commandWithSlashPath(words);
	return cmd && docs.commandPath(cmd.name);
}

/**
 * A slash command in code style (`shown`: its words as the renderer writes them), linked
 * with `url` to the help page of the command whose words are `words`, if it has one.
 */
export function slashCommandLink(
	docs: DocsRegistry,
	words: string,
	shown: string,
	url: (docsPath: string) => string,
): string {
	const page = slashDocsPath(docs, words);
	const code = "`/" + shown + "`";
	return page === undefined ? code : `[${code}](${url(page)})`;
}
