// The docs markup's functions and the arguments each takes. Every renderer handles each of
// them (a Renderers table has a key per function), and confirmMarkup refuses text that
// calls anything else, so a page can't use a function one renderer doesn't know.

import assert from "assert";
import { slashPathWords } from "../../bot/framework/slash-mentions";
import { ownGet } from "../../lib/safekeys";
import { renderMarkup, type MarkupArg } from "./parse";

/** {Emoji|name}: the bot's own emojis, and sub10, a server's emoji in examples. */
const DOCS_EMOJIS = ["success", "failure", "warning", "sub10"] as const;
export type DocsEmoji = (typeof DOCS_EMOJIS)[number];
export const isDocsEmoji = (name: string): name is DocsEmoji =>
	(DOCS_EMOJIS as readonly string[]).includes(name);

const count =
	(min: number, max = min) =>
	(args: readonly unknown[]) =>
		assert.ok(
			args.length >= min && args.length <= max,
			`takes ${min === max ? min : `${min} to ${max}`} arguments, got ${args.length}`,
		);
const one = count(1);

/** Each function and what checks its arguments (it throws when they're wrong). */
const FUNCTIONS = {
	/** a page's title */
	Title: one,
	/** {Heading|text} or {Heading|text|id}: a section heading; `id` is its anchor on the website */
	Heading: count(1, 2),
	/** {List|first item|second item|…}: a bulleted list, one argument per item */
	List: count(1, Infinity),
	/** a text command, its arguments after its name; optionally the page it links to */
	Command: count(1, 2),
	/** {SlashMention|ticket welcome}: a slash command (top-level name and up to two more words) */
	SlashMention: (args: MarkupArg[]) => {
		one(args);
		if (!slashPathWords(args[0]!.raw))
			throw new Error("not a slash command: " + args[0]!.raw);
	},
	/** the bot's mention */
	Interpunct: count(0),
	Optional: one,
	Required: one,
	/** what a member types (after the prefix) */
	ExampleUserMessage: one,
	Role: one,
	Channel: one,
	Atmention: one,
	/** a duration placeholder */
	Duration: count(0, Infinity),
	Bold: one,
	Code: one,
	Blockquote: one,
	Screenshot: one,
	Emoji: (args: MarkupArg[]) => {
		one(args);
		const name = args[0]!.raw;
		if (!isDocsEmoji(name)) throw new Error("Invalid emoji " + name);
	},
	/** a command's usage and summary, as a list item */
	CmdSummary: one,
	/** a docs page's title, summary and link, as a list item */
	LinkSummary: one,
	/** a link to a docs page, titled */
	LinkDocs: one,
	/** {Link|url|text} */
	Link: count(1, 2),
	/** nothing: for a page with no text */
	Nothing: count(0),
};

type MarkupFunction = keyof typeof FUNCTIONS;

/** A renderer's implementation of every function. */
export type Renderers = {
	[F in MarkupFunction]: (args: MarkupArg[]) => string;
};

/**
 * `renderers`' answer to a call of `fn`; `unknown`'s for a function the table doesn't have
 * (text that confirmMarkup didn't check).
 */
export function callRenderer(
	renderers: Renderers,
	fn: string,
	args: MarkupArg[],
	unknown: (args: MarkupArg[]) => string,
): string {
	return Object.hasOwn(renderers, fn)
		? renderers[fn as MarkupFunction](args)
		: unknown(args);
}

/** Throws if the markup is malformed, calls a function that doesn't exist, or calls one wrongly. */
export function confirmMarkup(markup: string): void {
	renderMarkup(markup, {
		text: () => "",
		call(fn, args) {
			const check = ownGet(FUNCTIONS, fn);
			if (!check)
				throw new Error("docs markup function {" + fn + "} not found");
			check(args);
			return "[[Confirm{" + fn + "}]]";
		},
	});
}
