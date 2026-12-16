// What a Text or a Plain is made of (markup.ts, i18n.ts): a tree that stays one until the
// framework puts it into what it sends Discord, where it is rendered to a string (render).
// A catalog's text keeps its key (an `entry` node) and each template its own text and
// values (a `piece`), so the string review (plans/string-review.md) can tell which string
// each part of a message came from and render it again with a string written otherwise.
//
// No imports: the string review's page renders these trees too.

/** A text's tree. */
export type TextNode =
	/** a catalog's text (strings.en.ts), by its key: `autodelete.rule.sentence` */
	| { readonly k: "entry"; readonly key: string; readonly node: TextNode }
	/**
	 * a template's text and its values, or a string of a catalog (no values): `strings` has
	 * one more item than `values`
	 */
	| {
			readonly k: "piece";
			readonly strings: readonly string[];
			readonly values: readonly TextNode[];
			/** the catalog string it is, set by the string review (scripts/strings/trees.mts) */
			readonly id?: string;
	  }
	/** text as it is: markdown, or plain text */
	| { readonly k: "str"; readonly s: string; readonly id?: string }
	/** plain text written as markdown that shows it as it is (escapeMarkdown) */
	| { readonly k: "escape"; readonly node: TextNode }
	/** one after another */
	| { readonly k: "seq"; readonly nodes: readonly TextNode[] }
	/** cut to at most `max` characters, ending in `mark` ("…" when not given) when it was cut */
	| {
			readonly k: "cut";
			readonly max: number;
			readonly node: TextNode;
			readonly mark?: string;
	  }
	/**
	 * text made from `node` by a function the tree doesn't know (the docs markup's
	 * renderers): `s`, the strings in `node` its source
	 */
	| { readonly k: "rendered"; readonly node: TextNode; readonly s: string }
	/** the `n`th of the parts of at most `max` characters it is split into at newlines (splitParts) */
	| {
			readonly k: "part";
			readonly max: number;
			readonly n: number;
			readonly node: TextNode;
	  };

type Piece = Extract<TextNode, { k: "piece" }>;

export const str = (s: string): TextNode => ({ k: "str", s });

/** A part of a rendered text, with the entries and pieces it is in (outermost first). */
export type Segment = { text: string; owners: readonly TextNode[] };

/** Backslash-escapes what Discord would read as markdown, mentions or links. */
export function escapeMarkdown(text: string): string {
	return text
		.replace(/[\\*_~`|<[\]]/g, "\\$&")
		.replace(/^([#>+-]|\d+\.)/gm, "\\$1");
}

/** How the string review renders a tree: some pieces written otherwise. */
export type RenderOptions = {
	/** the strings and values to put in place of a piece's, or undefined to keep them */
	piece?: (
		p: Piece,
		owners: readonly TextNode[],
	) =>
		{ strings: readonly string[]; values: readonly TextNode[] } | undefined;
	/** the text to put in place of a str's, or undefined to keep it */
	str?: (
		s: Extract<TextNode, { k: "str" }>,
		owners: readonly TextNode[],
	) => string | undefined;
	/** what goes around an entry's text (the tests' pseudo-locale: ⟦ ⟧) */
	entry?: { open: string; close: string };
};

/** `node` as text. */
export function render(node: TextNode, o: RenderOptions = {}): string {
	return segments(node, o)
		.map((s) => s.text)
		.join("");
}

/** `node` as text, in parts that say what each came from. */
export function segments(node: TextNode, o: RenderOptions = {}): Segment[] {
	const out: Segment[] = [];
	walk(node, [], o, out);
	return out;
}

function walk(
	node: TextNode,
	owners: readonly TextNode[],
	o: RenderOptions,
	out: Segment[],
): void {
	switch (node.k) {
		case "str": {
			const s = o.str?.(node, owners) ?? node.s;
			// a catalog string (with an id) owns its text, as a piece does
			if (s)
				out.push({
					text: s,
					owners: node.id ? [...owners, node] : owners,
				});
			return;
		}
		case "seq":
			for (const n of node.nodes) walk(n, owners, o, out);
			return;
		case "entry": {
			const inner = [...owners, node];
			if (o.entry) out.push({ text: o.entry.open, owners: inner });
			walk(node.node, inner, o, out);
			if (o.entry) out.push({ text: o.entry.close, owners: inner });
			return;
		}
		case "piece": {
			const inner = [...owners, node];
			const { strings, values } = o.piece?.(node, owners) ?? node;
			strings.forEach((s, i) => {
				if (s) out.push({ text: s, owners: inner });
				const v = values[i];
				if (v && i < strings.length - 1) walk(v, inner, o, out);
			});
			return;
		}
		case "escape": {
			const parts: Segment[] = [];
			walk(node.node, owners, o, parts);
			out.push(...mapText(parts, escapeMarkdown));
			return;
		}
		case "cut": {
			const parts: Segment[] = [];
			walk(node.node, owners, o, parts);
			out.push(...cutSegments(parts, node.max, node.mark ?? "…"));
			return;
		}
		case "rendered": {
			// the function changed nothing: the text is its source's, part by part
			if (render(node.node) === node.s) {
				walk(node.node, owners, o, out);
				return;
			}
			const inner = [...owners, node];
			const ids = idsIn(node.node);
			out.push({
				text: node.s,
				owners: ids.length === 1 ? [...inner, ids[0]!] : inner,
			});
			return;
		}
		case "part": {
			const parts: Segment[] = [];
			walk(node.node, owners, o, parts);
			const text = parts.map((p) => p.text).join("");
			const range = splitParts(text, node.max)[node.n];
			if (range)
				out.push(...sliceSegments(parts, range.start, range.end));
			return;
		}
	}
}

/** The pieces and strs in `node` with an id (the catalog strings the review found in it). */
function idsIn(node: TextNode): TextNode[] {
	switch (node.k) {
		case "str":
			return node.id ? [node] : [];
		case "piece":
			return [...(node.id ? [node] : []), ...node.values.flatMap(idsIn)];
		case "seq":
			return node.nodes.flatMap(idsIn);
		default:
			return idsIn(node.node);
	}
}

/**
 * Where `text` is split into parts of at most `max` characters: at newlines, a line longer
 * than that cut into `max`-character pieces. A part is lines as they are in `text`, so it is
 * the text between `start` and `end`; the newlines between parts, and blank lines at the
 * start of one, are left out.
 */
export function splitParts(
	text: string,
	max: number,
): { start: number; end: number }[] {
	if (text.length <= max) return [{ start: 0, end: text.length }];
	// each line's pieces, by where they are in `text`
	const pieces: { start: number; end: number }[] = [];
	let at = 0;
	for (const line of text.split("\n")) {
		if (!line.length) pieces.push({ start: at, end: at });
		for (let i = 0; i < line.length; i += max)
			pieces.push({
				start: at + i,
				end: at + Math.min(i + max, line.length),
			});
		at += line.length + 1;
	}
	const parts: { start: number; end: number }[] = [];
	let part: { start: number; end: number } | undefined;
	for (const piece of pieces) {
		if (part && piece.end - part.start > max) {
			parts.push(part);
			part = undefined;
		}
		// an empty part takes the piece in its place: a blank line starts no part
		part =
			part && part.end > part.start
				? { start: part.start, end: piece.end }
				: piece;
	}
	if (part) parts.push(part);
	return parts.filter((p) => p.end > p.start);
}

/** The characters of `parts` from `start` to `end`, with their owners. */
function sliceSegments(
	parts: readonly Segment[],
	start: number,
	end: number,
): Segment[] {
	const out: Segment[] = [];
	let at = 0;
	for (const p of parts) {
		const from = Math.max(start - at, 0);
		const to = Math.min(end - at, p.text.length);
		if (to > from)
			out.push({ text: p.text.slice(from, to), owners: p.owners });
		at += p.text.length;
	}
	return out;
}

/**
 * `parts` with `fn` applied to their text as one string, for an `fn` that only puts
 * characters in (escapes): each inserted character goes with the character after it.
 */
function mapText(
	parts: readonly Segment[],
	fn: (text: string) => string,
): Segment[] {
	const input = parts.map((p) => p.text).join("");
	const output = fn(input);
	const owner = parts.flatMap((p) => [...p.text].map(() => p.owners));
	const inChars = [...input];
	const outChars = [...output];
	const out: Segment[] = [];
	const push = (c: string, owners: readonly TextNode[]) => {
		const last = out.at(-1);
		if (last && last.owners === owners) last.text += c;
		else out.push({ text: c, owners });
	};
	let j = 0;
	for (let i = 0; i < inChars.length; i++) {
		const owners = owner[i]!;
		while (j < outChars.length && outChars[j] !== inChars[i])
			push(outChars[j++]!, owners);
		if (j < outChars.length) push(outChars[j++]!, owners);
	}
	const end = owner.at(-1) ?? [];
	while (j < outChars.length) push(outChars[j++]!, end);
	return out;
}

/** `parts` cut to at most `max` characters, ending in `mark` when cut (lib/text truncate). */
function cutSegments(
	parts: readonly Segment[],
	max: number,
	mark: string,
): Segment[] {
	const length = parts.reduce((n, p) => n + p.text.length, 0);
	if (length <= max) return [...parts];
	const out: Segment[] = [];
	let left = max - mark.length;
	for (const p of parts) {
		if (left <= 0) break;
		const text = p.text.substring(0, left);
		out.push({ text, owners: p.owners });
		left -= text.length;
	}
	if (mark) out.push({ text: mark, owners: out.at(-1)?.owners ?? [] });
	return out;
}
