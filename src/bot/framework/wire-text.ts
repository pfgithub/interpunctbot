// Putting texts into what the framework sends Discord: each Text and Plain is rendered
// (text-tree.ts) into its field there, cut to the field's limit. When the string review
// records (plans/string-review.md), each field also keeps its tree, on the object it is in
// (treeKey), for the REST call to send beside the body
// (src/transport/discord-rest.ts).

import { markdownOf, Text } from "./markup";
import { Plain, plainOf, textOf, type PlainLike, type TextLike } from "./i18n";
import { str, type TextNode } from "./text-tree";

/**
 * The key under which an object of a payload keeps a field's tree, when it is recorded: a
 * symbol, so JSON leaves it out and spreading the object keeps it.
 */
export function treeKey(field: string): symbol {
	return Symbol.for(`interpunct.text-tree:${field}`);
}

/** The field a treeKey is for, or undefined if `key` isn't one. */
export function treeField(key: symbol): string | undefined {
	return /^interpunct\.text-tree:(.*)$/.exec(key.description ?? "")?.[1];
}

let recording = false;

/** Keep each field's tree from now on (the string review's recording). */
export function recordTextTrees(on: boolean): void {
	recording = on;
}

/** The tree of a plain text: a Plain's, or an Unlocalized string's. */
function plainNode(value: PlainLike): TextNode {
	return value instanceof Plain ? value.node : str(value);
}

const cut = (node: TextNode, max: number | undefined): TextNode =>
	max === undefined ? node : { k: "cut", max, node };

/** `{ [field]: value as plain text }`, cut to `max`; `{}` when it is undefined. */
export function plainField<K extends string>(
	field: K,
	value: PlainLike,
	max?: number,
): { [P in K]: string };
export function plainField<K extends string>(
	field: K,
	value: PlainLike | undefined,
	max?: number,
): { [P in K]?: string };
export function plainField<K extends string>(
	field: K,
	value: PlainLike | undefined,
	max?: number,
): { [P in K]?: string } {
	if (value === undefined) return {};
	const node = cut(plainNode(value), max);
	const out: Record<string | symbol, unknown> = {
		[field]: plainOf(new Plain(node)),
	};
	if (recording) out[treeKey(field)] = node;
	return out as { [P in K]?: string };
}

/** `{ [field]: value as markdown }`, cut to `max`; `{}` when it is undefined. */
export function markdownField<K extends string>(
	field: K,
	value: TextLike,
	max?: number,
): { [P in K]: string };
export function markdownField<K extends string>(
	field: K,
	value: TextLike | undefined,
	max?: number,
): { [P in K]?: string };
export function markdownField<K extends string>(
	field: K,
	value: TextLike | undefined,
	max?: number,
): { [P in K]?: string } {
	if (value === undefined) return {};
	const text = textOf(value);
	const node = cut(text.node, max);
	const out: Record<string | symbol, unknown> = {
		[field]: markdownOf(new Text(node, text.pings)),
	};
	if (recording) out[treeKey(field)] = node;
	return out as { [P in K]?: string };
}
