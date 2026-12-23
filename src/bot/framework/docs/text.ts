// Docs text: Discord markdown with helper calls in it ({Command|purge}, {Interpunct}:
// text-tree.ts HELPERS), as a catalog's text is. Here: building it in code, and checking its
// calls. What each call shows is helpers.ts's, for each place docs are shown.

import assert from "assert";
import type { Plain } from "../i18n";
import type { DocsRegistry } from "./registry";
import { slashPathWords } from "../slash-mentions";
import {
	childrenOf,
	parseCalls,
	piece,
	str,
	type CallPart,
	type Helper,
	type TextNode,
} from "../text-tree";

/** A docs text: Discord markdown with helper calls in it, as a catalog's text is. */
export type DocsText = TextNode;

/** {Emoji|name}: the bot's own emojis, and sub10, a server's emoji in examples. */
const DOCS_EMOJIS = ["success", "failure", "warning", "sub10"] as const;
export type DocsEmoji = (typeof DOCS_EMOJIS)[number];
export const isDocsEmoji = (name: string): name is DocsEmoji =>
	(DOCS_EMOJIS as readonly string[]).includes(name);

const count =
	(min: number, max = min) =>
	(args: readonly string[]) =>
		assert.ok(
			args.length >= min && args.length <= max,
			`takes ${min === max ? min : `${min} to ${max}`} arguments, got ${args.length}`,
		);
const one = count(1);

/** What each helper takes; each throws when its arguments are wrong. */
const ARGUMENTS: Record<Helper, (args: readonly string[]) => void> = {
	Command: count(1, 2),
	Slash: (args) => {
		one(args);
		if (!slashPathWords(args[0]!))
			throw new Error("not a slash command: " + args[0]);
	},
	Interpunct: count(0),
	Optional: one,
	Required: one,
	Example: one,
	Mention: one,
	Emoji: (args) => {
		one(args);
		if (!isDocsEmoji(args[0]!)) throw new Error("Invalid emoji " + args[0]);
	},
	// its address, and its alt text
	Screenshot: count(1, 2),
	CmdSummary: one,
	LinkSummary: one,
	LinkDocs: one,
};

/**
 * What's wrong with the calls in `text`, one line each: a helper called wrongly, or a page
 * or command it names that doesn't exist.
 */
export function callProblems(docs: DocsRegistry, text: DocsText): string[] {
	const problems: string[] = [];
	const check = (parts: readonly CallPart[], values: readonly TextNode[]) => {
		for (const p of parts) {
			if (!("fn" in p)) continue;
			p.args.forEach((a) => check(a, values));
			const args = p.args.map((a) => written(a, values));
			try {
				ARGUMENTS[p.fn](args);
			} catch (e) {
				problems.push(`${p.source}: ${(e as Error).message}`);
				continue;
			}
			const first = args[0] ?? "";
			if (first.includes("${…}")) continue;
			if (
				(p.fn === "LinkDocs" || p.fn === "LinkSummary") &&
				!docs.page(first)
			)
				problems.push(`links to a missing page ${first}`);
			if (p.fn === "CmdSummary" && docs.commandPath(first) === undefined)
				problems.push(`summarises a command with no page "${first}"`);
			if (p.fn === "Command" && !docs.namesCommand(first))
				problems.push(
					`refers to a command that doesn't exist "${first}"`,
				);
		}
	};
	eachPiece(text, (p) => check(parseCalls(p.strings), p.values));
	// a value is text as it is: a call in one is shown as written
	const inValues = (node: TextNode): void => {
		if (node.k === "str" && parseCalls([node.s]).some((p) => "fn" in p))
			problems.push(
				`a helper call in a value is shown as written, not called: ${node.s}`,
			);
		childrenOf(node).forEach(inValues);
	};
	inValues(text);
	return problems;
}

function eachPiece(
	node: TextNode,
	fn: (p: Extract<TextNode, { k: "piece" }>) => void,
): void {
	if (node.k === "piece") fn(node);
	childrenOf(node).forEach((n) => eachPiece(n, fn));
}

/**
 * Every helper call in `text`, inner calls too, with its arguments as written: a value that
 * is text as it is, `${…}` for any other.
 */
export function callsIn(
	text: DocsText,
): { fn: Helper; args: readonly string[] }[] {
	const calls: { fn: Helper; args: readonly string[] }[] = [];
	const add = (parts: readonly CallPart[], values: readonly TextNode[]) => {
		for (const p of parts) {
			if (!("fn" in p)) continue;
			calls.push({
				fn: p.fn,
				args: p.args.map((a) => written(a, values)),
			});
			p.args.forEach((a) => add(a, values));
		}
	};
	eachPiece(text, (p) => add(parseCalls(p.strings), p.values));
	return calls;
}

/** A call's argument as written: a value that is text as it is (a str), `${…}` for any other. */
function written(
	arg: readonly CallPart[],
	values: readonly TextNode[],
): string {
	return arg
		.map((x) => {
			if ("text" in x) return x.text;
			const v = "value" in x ? values[x.value] : undefined;
			return v?.k === "str" ? v.s : "${…}";
		})
		.join("");
}

/** The commands `text` names with {Command|…} or {CmdSummary|…}, as written. */
export function commandsNamed(text: DocsText): Set<string> {
	return new Set(
		callsIn(text)
			.filter((c) => c.fn === "Command" || c.fn === "CmdSummary")
			.map((c) => c.args[0] ?? ""),
	);
}

/**
 * A catalog's text as docs text. A bare string (a test feature's, or a catalog entry with no
 * values) is read for helper calls as a catalog's is.
 */
export function docsTextOf(text: Plain | string): DocsText {
	return typeof text === "string" ? piece([text]) : text.node;
}

/** Text and other texts one after another. */
export const docsSeq = (...parts: (string | TextNode)[]): TextNode => ({
	k: "seq",
	nodes: parts.map((p) => (typeof p === "string" ? str(p) : p)),
});

/** A call of `fn` with `args` (built by the code: a command's usage line, an example). */
export function docsCall(fn: Helper, ...args: (string | TextNode)[]): TextNode {
	return {
		k: "piece",
		strings: args.length
			? [`{${fn}|`, ...args.slice(1).map(() => "|"), "}"]
			: [`{${fn}}`],
		values: args.map((a) => (typeof a === "string" ? str(a) : a)),
	};
}
