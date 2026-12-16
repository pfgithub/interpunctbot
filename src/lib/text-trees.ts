// Where a payload keeps the trees of its texts (src/bot/framework/text-tree.ts) while the
// string review records them (plans/string-review.md): each object of the payload keeps a
// field's tree under a symbol (treeKey), so JSON leaves it out and spreading keeps it. The
// framework puts them there (src/bot/framework/wire-text.ts); the REST client takes them
// out (src/transport/text-trees.ts).

/** The key under which an object keeps `field`'s tree. */
export function treeKey(field: string): symbol {
	return Symbol.for(`interpunct.text-tree:${field}`);
}

/** The field a treeKey is for, or undefined if `key` isn't one. */
function treeField(key: symbol): string | undefined {
	return /^interpunct\.text-tree:(.*)$/.exec(key.description ?? "")?.[1];
}

/** A text's tree, at its place in a payload: `["data", "components", 0, "content"]`. */
export type PlacedTree = { path: (string | number)[]; tree: unknown };

/** The trees in `payload`, each at the path of its field. */
export function treesIn(payload: unknown): PlacedTree[] {
	const out: PlacedTree[] = [];
	const walk = (v: unknown, path: (string | number)[]) => {
		if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i]));
		else if (typeof v === "object" && v != null) {
			for (const sym of Object.getOwnPropertySymbols(v)) {
				const field = treeField(sym);
				if (field !== undefined)
					out.push({
						path: [...path, field],
						tree: (v as Record<symbol, unknown>)[sym],
					});
			}
			for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
		}
	};
	walk(payload, []);
	return out;
}
