// Which catalog string each part of a recorded text is, for the string review: the bot
// records each text it sends as its tree (src/bot/framework/text-tree.ts), and a catalog's
// text is in it under its key (an `entry` node). Each template in it (a `piece`) is the
// string of that key, or of a function or value its strings file defines beside the
// catalog, whose text is the template's own text; a string put in a template as it is (a
// `str`, from `"a" : "b"` in a value) is the one whose text it is. The id goes on the node
// (`id`), where the review page renders the tree again with the string written otherwise.

import type { TextNode } from "../../src/bot/framework/text-tree.ts";
import type { Entry } from "./catalog.mts";

/** A value in a string's text: `${name}`. */
const SLOT = /\$\{[^}]*\}/;

/** A key's area: `autodelete` of `autodelete.rule.sentence` or `autodelete@sentenceRest`. */
const areaOf = (key: string) => key.split(/[.@]/)[0]!;

type Candidate = { id: string; parts: readonly string[] };

/** Gives the nodes of recorded trees the ids of the strings they are (`identify`). */
export class StringIds {
	private byKey = new Map<string, Candidate[]>();
	private helpers = new Map<string, Candidate[]>();

	constructor(catalog: readonly Entry[]) {
		for (const e of catalog) {
			const c = { id: e.id, parts: e.text.split(SLOT) };
			const add = (map: Map<string, Candidate[]>, k: string) =>
				map.set(k, [...(map.get(k) ?? []), c]);
			add(this.byKey, e.key);
			if (e.key.includes("@")) add(this.helpers, areaOf(e.key));
		}
	}

	/** The string whose text is `parts` (a template's text between its values) under `key`. */
	private find(key: string, parts: readonly string[]): string | undefined {
		const same = (c: Candidate) =>
			c.parts.length === parts.length &&
			c.parts.every((p, i) => p === parts[i]);
		return (
			this.byKey.get(key)?.find(same) ??
			this.helpers.get(areaOf(key))?.find(same)
		)?.id;
	}

	/** `tree` with an `id` on each piece and str that is a catalog string. */
	identify(tree: TextNode): TextNode {
		const walk = (n: TextNode, key: string | undefined): TextNode => {
			switch (n.k) {
				case "entry":
					return { ...n, node: walk(n.node, n.key) };
				case "piece": {
					const id =
						key === undefined
							? undefined
							: this.find(key, n.strings);
					return {
						...n,
						...(id === undefined ? {} : { id }),
						values: n.values.map((v) => walk(v, key)),
					};
				}
				case "str": {
					const id =
						key === undefined || !n.s
							? undefined
							: this.find(key, [n.s]);
					return id === undefined ? n : { ...n, id };
				}
				case "seq":
					return { ...n, nodes: n.nodes.map((x) => walk(x, key)) };
				case "escape":
				case "cut":
				case "part":
				case "lines":
				case "rendered":
				case "call":
					return { ...n, node: walk(n.node, key) };
				case "bound": {
					const node = walk(n.node, key);
					return {
						...n,
						node: node as typeof n.node,
						values: n.values.map((v) => walk(v, key)),
						out: walk(n.out, key),
					};
				}
				case "slot":
					return n;
			}
		};
		return walk(tree, undefined);
	}
}
