// The docs markup's functions and the arguments each takes. Every renderer handles each of
// them (a Renderers table has a key per function), and confirmMarkup refuses text that
// calls anything else, so a page can't use a function one renderer doesn't know.

import assert from "assert";
import { slashPathWords } from "../../bot/slash-mentions";
import { ownGet } from "../../lib/safekeys";
import { permissionText } from "../slash-forms";
import { renderMarkup, type MarkupArg } from "./parse";

/** {Emoji|name}: the bot's own emojis, and sub10, a server's emoji in examples. */
export const DOCS_EMOJIS = ["success", "failure", "warning", "sub10"] as const;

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
	Heading: one,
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
	/** {Perm|runner or bot|permission}: who needs which permission, in words */
	Perm: (args: MarkupArg[]) => {
		count(2)(args);
		// throws for a kind or name it has no words for
		permissionText(args[0]!.raw, args[1]!.raw);
	},
	Optional: one,
	Required: one,
	/** what a member types (after the prefix) */
	ExampleUserMessage: one,
	ExampleUserMessageNoPfx: one,
	ExampleBotMessage: one,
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
		if (!(DOCS_EMOJIS as readonly string[]).includes(name))
			throw new Error("Invalid emoji " + name);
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

export type MarkupFunction = keyof typeof FUNCTIONS;

/** A renderer's implementation of every function. */
export type Renderers = {
	[F in MarkupFunction]: (args: MarkupArg[]) => string;
};

/** Throws if the markup is malformed, calls a function that doesn't exist, or calls one wrongly. */
export function confirmMarkup(markup: string): void {
	renderMarkup(markup, {
		text: () => "",
		call(fn, args) {
			const check = ownGet(FUNCTIONS, fn);
			if (!check) throw new Error("dg function {" + fn + "} not found");
			check(args);
			return "[[Confirm{" + fn + "}]]";
		},
	});
}
