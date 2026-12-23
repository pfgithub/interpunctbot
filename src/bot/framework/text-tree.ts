// What a Text or a Plain is made of (markup.ts, i18n.ts): a tree that stays one until the
// framework puts it into what it sends Discord, where it is rendered to a string (render).
// A catalog's text keeps its key (an `entry` node) and each template its own text and
// values (a `piece`), so the string review (plans/string-review.md) can tell which entry
// each part of a message came from and make it again with the entry's code edited.
//
// No imports: the string review's page renders these trees too.

/** A text's tree. */
export type TextNode =
	/**
	 * a catalog's text (strings.en.ts), by its key: `autodelete.rule.sentence`; `args`, what
	 * its function was given, while the string review records (keyedCatalog); `items`, its
	 * place in its key's list (and in the list in that, for a list of lists)
	 */
	| {
			readonly k: "entry";
			readonly key: string;
			readonly node: TextNode;
			readonly args?: readonly EntryArg[];
			readonly items?: readonly number[];
	  }
	/**
	 * a template's text and its values, or a string of a catalog (no values): `strings` has
	 * one more item than `values`
	 */
	| {
			readonly k: "piece";
			readonly strings: readonly string[];
			readonly values: readonly TextNode[];
	  }
	/** text as it is: markdown, or plain text */
	| { readonly k: "str"; readonly s: string }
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
	 * text made from `node` by a function the tree doesn't know (a slash description cut
	 * to a sentence): `s`, the strings in `node` its source; `shown`, `s` as a tree with
	 * the entries in it, where it is known (a website page's text made into HTML,
	 * src/bot/site/record.ts)
	 */
	| {
			readonly k: "rendered";
			readonly node: TextNode;
			readonly s: string;
			readonly shown?: TextNode;
	  }
	/**
	 * a catalog text with helper calls in it ({Command|ticket}: HELPERS) as one place shows
	 * it (bindCalls): `out` is its text there, made of its text, `call`s and `slot`s
	 * (`values`, its values bound in turn)
	 */
	| {
			readonly k: "bound";
			readonly node: Piece;
			readonly out: TextNode;
			readonly values: readonly TextNode[];
	  }
	/** a helper call's result in a bound text: `key` says which call it is (callKey) */
	| { readonly k: "call"; readonly key: string; readonly node: TextNode }
	/** a bound text's value number `n` */
	| { readonly k: "slot"; readonly n: number }
	/** the `n`th of the parts of at most `max` characters it is split into at newlines (splitParts) */
	| {
			readonly k: "part";
			readonly max: number;
			readonly n: number;
			readonly node: TextNode;
	  }
	/**
	 * lines `from` to `to` (to its end when not given) of `node`'s text, once that is
	 * trimmed and each run of blank lines made one (pageLines); `skip`: the first characters
	 * of the first of them left out (a heading's `### `)
	 */
	| {
			readonly k: "lines";
			readonly from: number;
			readonly to?: number;
			readonly skip?: number;
			readonly node: TextNode;
	  };

type Piece = Extract<TextNode, { k: "piece" }>;
export type EntryNode = Extract<TextNode, { k: "entry" }>;

/**
 * A value a catalog function was given, as JSON: a Text's or a Plain's tree, a list, an
 * object, a date, or what can't be given again (`opaque`, its description).
 */
export type EntryArg =
	| string
	| number
	| boolean
	| null
	| { readonly undefined: true }
	| { readonly text: TextNode }
	| { readonly plain: TextNode }
	| { readonly date: string }
	| { readonly list: readonly EntryArg[] }
	| { readonly object: readonly (readonly [string, EntryArg])[] }
	| { readonly opaque: string };

export const str = (s: string): TextNode => ({ k: "str", s });

/** A template's text and its values (a catalog's text, read for helper calls). */
export const piece = (
	strings: readonly string[],
	values: readonly TextNode[] = [],
): TextNode => ({ k: "piece", strings, values });

/** A part of a rendered text, with the entries and pieces it is in (outermost first). */
export type Segment = { text: string; owners: readonly TextNode[] };

/** Backslash-escapes what Discord would read as markdown, mentions or links. */
export function escapeMarkdown(text: string): string {
	return text
		.replace(/[\\*_~`|<[\]]/g, "\\$&")
		.replace(/^([#>+-]|\d+\.)/gm, "\\$1");
}

/** How a tree is rendered. */
export type RenderOptions = {
	/**
	 * what goes around an entry's text (the tests' pseudo-locale: ⟦ ⟧; the website's
	 * recording: a mark that names the entry, src/bot/site/record.ts)
	 */
	entry?: { open: string | ((entry: EntryNode) => string); close: string };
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
		case "str":
			if (node.s) out.push({ text: node.s, owners });
			return;
		case "seq":
			for (const n of node.nodes) walk(n, owners, o, out);
			return;
		case "entry": {
			const inner = [...owners, node];
			if (o.entry) {
				const { open } = o.entry;
				out.push({
					text: typeof open === "string" ? open : open(node),
					owners: inner,
				});
			}
			walk(node.node, inner, o, out);
			if (o.entry) out.push({ text: o.entry.close, owners: inner });
			return;
		}
		case "piece": {
			const inner = [...owners, node];
			const { strings, values } = node;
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
			if (node.shown) {
				walk(node.shown, inner, o, out);
				return;
			}
			// the text is its entry's, when its source is one entry's text
			const entries = entriesIn(node.node);
			out.push({
				text: node.s,
				owners: entries.length === 1 ? [...inner, entries[0]!] : inner,
			});
			return;
		}
		case "bound": {
			const inner = [...owners, node.node];
			walkBound(node, node.out, inner, o, out);
			return;
		}
		case "call":
			walk(node.node, owners, o, out);
			return;
		case "slot":
			// only inside a bound text (walkBound)
			return;
		case "part": {
			const parts: Segment[] = [];
			walk(node.node, owners, o, parts);
			const text = parts.map((p) => p.text).join("");
			const range = splitParts(text, node.max)[node.n];
			if (range)
				out.push(...sliceSegments(parts, range.start, range.end));
			return;
		}
		case "lines": {
			// the lines of the text itself; the entries' marks go back around what's kept
			const parts: Segment[] = [];
			walk(node.node, owners, {}, parts);
			const text = parts.map((p) => p.text).join("");
			const kept = keepSegments(
				parts,
				pageLines(text, node.from, node.to, node.skip),
			);
			out.push(
				...(o.entry ? withMarks(kept, owners.length, o.entry) : kept),
			);
			return;
		}
	}
}

/**
 * Which characters of `text` are lines `from` to `to` of it, once it is trimmed and each run
 * of blank lines made one: as a page shows it, its heading line apart.
 */
function pageLines(
	text: string,
	from: number,
	to?: number,
	skip = 0,
): boolean[] {
	const keep: boolean[] = new Array<boolean>(text.length).fill(false);
	// the indexes of the characters kept, as one string
	const kept: number[] = [];
	const start = text.search(/\S/);
	if (start < 0) return keep;
	const end = text.trimEnd().length;
	for (let i = start; i < end; i++)
		if (!(text[i] === "\n" && text[i - 1] === "\n" && text[i - 2] === "\n"))
			kept.push(i);
	const lines = kept
		.map((i) => text[i])
		.join("")
		.split("\n");
	let at = 0;
	lines.forEach((line, n) => {
		if (n >= from && (to === undefined || n < to)) {
			const last = to === undefined ? lines.length - 1 : to - 1;
			// the newline after a line that isn't the last one shown
			const length = line.length + (n < last ? 1 : 0);
			const first = n === from ? Math.min(skip, line.length) : 0;
			for (let i = at + first; i < at + length; i++)
				keep[kept[i]!] = true;
		}
		at += line.length + 1;
	});
	return keep;
}

/**
 * `parts` with each entry they are from marked around them again (RenderOptions.entry), as
 * walk marks an entry: the entries in their owners after the first `depth`, which are
 * marked outside them.
 */
function withMarks(
	parts: readonly Segment[],
	depth: number,
	entry: NonNullable<RenderOptions["entry"]>,
): Segment[] {
	const out: Segment[] = [];
	/** the entries open, outermost first, each with its owners up to itself */
	let open: { node: EntryNode; owners: readonly TextNode[] }[] = [];
	const close = (keep: number) => {
		for (const e of open.slice(keep).reverse())
			out.push({ text: entry.close, owners: e.owners });
		open = open.slice(0, keep);
	};
	for (const p of parts) {
		const chain = p.owners.flatMap((n, i) =>
			i >= depth && n.k === "entry"
				? [{ node: n, owners: p.owners.slice(0, i + 1) }]
				: [],
		);
		let same = 0;
		while (
			same < open.length &&
			same < chain.length &&
			open[same]!.node === chain[same]!.node
		)
			same++;
		close(same);
		for (const e of chain.slice(same)) {
			const { open: mark } = entry;
			out.push({
				text: typeof mark === "string" ? mark : mark(e.node),
				owners: e.owners,
			});
			open.push(e);
		}
		out.push(p);
	}
	close(0);
	return out;
}

/** The characters of `parts` that `keep` says, with their owners. */
function keepSegments(
	parts: readonly Segment[],
	keep: readonly boolean[],
): Segment[] {
	const out: Segment[] = [];
	let at = 0;
	for (const p of parts) {
		const text = p.text
			.split("")
			.filter((_, i) => keep[at + i])
			.join("");
		if (text) out.push({ text, owners: p.owners });
		at += p.text.length;
	}
	return out;
}

/** The nodes right under `node`: a bound text's source, its values and what it shows. */
export function childrenOf(node: TextNode): readonly TextNode[] {
	switch (node.k) {
		case "str":
		case "slot":
			return [];
		case "piece":
			return node.values;
		case "seq":
			return node.nodes;
		case "bound":
			return [node.node, ...node.values, node.out];
		case "rendered":
			return node.shown ? [node.node, node.shown] : [node.node];
		default:
			return [node.node];
	}
}

/** The outermost entries in `node`. */
function entriesIn(node: TextNode): TextNode[] {
	return node.k === "entry" ? [node] : childrenOf(node).flatMap(entriesIn);
}

/** `out` of `b`, its slots its bound values. */
function walkBound(
	b: Extract<TextNode, { k: "bound" }>,
	out: TextNode,
	owners: readonly TextNode[],
	o: RenderOptions,
	segs: Segment[],
): void {
	if (out.k === "slot") {
		const v = b.values[out.n];
		if (v) walk(v, owners, o, segs);
	} else if (out.k === "seq")
		for (const n of out.nodes) walkBound(b, n, owners, o, segs);
	else walk(out, owners, o, segs);
}

/**
 * The helpers a catalog's text may call: {Name} or {Name|argument|…}. Each place that shows
 * text (Discord, the website, plain text) gives each its own meaning
 * (src/bot/framework/docs/helpers.ts). A `{` that starts no call of one is text.
 */
const HELPERS = [
	/** {Command|purge {Required|count}}: a command as typed after the prefix; |a docs path to link it to */
	"Command",
	/** {Slash|ticket welcome}: a slash command, mentioned */
	"Slash",
	/** the bot */
	"Interpunct",
	/** an argument's placeholder: {Optional|reason} */
	"Optional",
	"Required",
	/** what a member types (after the prefix), as an example */
	"Example",
	/** {Mention|@moderators}, {Mention|#general}: an example's mention */
	"Mention",
	/** {Emoji|success}: one of the bot's emojis (or sub10, a server's emoji in examples) */
	"Emoji",
	/** {Screenshot|url|alt text}: a picture; the alt text describes it */
	"Screenshot",
	/** {CmdSummary|purge}: a command's usage and summary, as a list item */
	"CmdSummary",
	/** {LinkSummary|/help/ticket}: a page's title, summary and link, as a list item */
	"LinkSummary",
	/** {LinkDocs|/help/ticket}: a link to a page, by its title */
	"LinkDocs",
] as const;
export type Helper = (typeof HELPERS)[number];
const isHelper = (name: string): name is Helper =>
	(HELPERS as readonly string[]).includes(name);

/** A part of a text with calls: text, a value (by its number) or a call. */
export type CallPart =
	| { text: string }
	| { value: number }
	| {
			fn: Helper;
			args: readonly (readonly CallPart[])[];
			/** the call as written, `${…}` for a value */
			source: string;
	  };

/** Where a value is, in the text parseCalls reads: a template's strings joined. */
const VALUE = "\u0000";

/** A template's text (its `strings`, with a value between each two) as text and calls. */
export function parseCalls(strings: readonly string[]): CallPart[] {
	const text = strings.join(VALUE);
	let at = 0;
	let value = 0;
	/** parts up to one of `stops` at this depth (or the end) */
	const parts = (stops: string): CallPart[] => {
		const out: CallPart[] = [];
		let run = "";
		const flush = () => {
			if (run) out.push({ text: run });
			run = "";
		};
		while (at < text.length && !stops.includes(text[at]!)) {
			const c = text[at]!;
			if (c === VALUE) {
				flush();
				out.push({ value: value++ });
				at++;
			} else if (c === "`") {
				// a code span is literal: a { in it starts no call
				const ticks = /^`+/.exec(text.slice(at))![0];
				const end = text.indexOf(ticks, at + ticks.length);
				const span =
					end < 0 ? ticks : text.slice(at, end + ticks.length);
				for (const x of span) {
					if (x === VALUE) {
						flush();
						out.push({ value: value++ });
					} else run += x;
				}
				at += span.length;
			} else if (c === "{") {
				const call = callAt();
				if (call) {
					flush();
					out.push(call);
				} else {
					run += c;
					at++;
				}
			} else {
				run += c;
				at++;
			}
		}
		flush();
		return out;
	};
	/** the call at `at` ({Name…}), or undefined (and `at` as it was) */
	const callAt = (): CallPart | undefined => {
		const start = at;
		const startValue = value;
		const name = /^\{([A-Za-z]+)(?=[|}])/.exec(text.slice(at))?.[1];
		if (name === undefined || !isHelper(name)) return undefined;
		at += name.length + 1;
		const args: CallPart[][] = [];
		while (text[at] === "|") {
			at++;
			args.push(parts("|}"));
		}
		if (text[at] !== "}") {
			at = start;
			value = startValue;
			return undefined;
		}
		at++;
		return {
			fn: name,
			args,
			source: text.slice(start, at).replaceAll(VALUE, "${…}"),
		};
	};
	return parts("");
}

/** Which call `p` is in a bound text: its name and arguments, values as `valueText` gives them. */
function callKey(
	p: Extract<CallPart, { fn: string }>,
	valueText: (n: number) => string,
): string {
	const text = (ps: readonly CallPart[]): string =>
		ps
			.map((x) =>
				"text" in x
					? x.text
					: "value" in x
						? valueText(x.value)
						: callKey(x, valueText),
			)
			.join("");
	return `{${[p.fn, ...p.args.map(text)].join("|")}}`;
}

/** A call's argument for what gives it meaning: its text, values and calls in it as `text` of each. */
export type CallArg = readonly CallPart[];

/**
 * `node` with each catalog text that has calls in it bound (a `bound` node): `call` gives
 * what a call shows. Text without calls stays as it is.
 */
export function bindCalls(
	node: TextNode,
	call: (
		fn: Helper,
		args: readonly string[],
		bindArg: (arg: CallArg) => TextNode,
	) => TextNode,
): TextNode {
	return bindWith(node, (p, _key, argText, bindArg) =>
		call(p.fn, p.args.map(argText), bindArg),
	);
}

/**
 * `node` (a catalog text the string review evaluated again) bound as `was` (what the
 * recording sent) was: a call it has too shows what it showed there, a new call its
 * source. Unbound when `was` has nothing bound.
 */
export function rebind(node: TextNode, was: TextNode): TextNode {
	const known = new Map<string, TextNode>();
	let bound = false;
	const find = (n: TextNode): void => {
		if (n.k === "bound") bound = true;
		if (n.k === "call") known.set(n.key, n.node);
		childrenOf(n).forEach(find);
	};
	find(was);
	if (!bound) return node;
	return bindWith(node, (p, key) => known.get(key) ?? str(p.source));
}

function bindWith(
	node: TextNode,
	call: (
		p: Extract<CallPart, { fn: string }>,
		key: string,
		argText: (arg: CallArg) => string,
		bindArg: (arg: CallArg) => TextNode,
	) => TextNode,
): TextNode {
	const bind = (n: TextNode): TextNode => {
		switch (n.k) {
			case "piece": {
				const values = n.values.map(bind);
				const parts = parseCalls(n.strings);
				if (!parts.some((p) => "fn" in p)) return { ...n, values };
				const valueText = (i: number) => render(values[i] ?? str(""));
				const argText = (ps: CallArg) =>
					render(resolveSlots(toNode(ps), values));
				const toNode = (ps: readonly CallPart[]): TextNode => ({
					k: "seq",
					nodes: ps.map((p): TextNode => {
						if ("text" in p) return str(p.text);
						if ("value" in p) return { k: "slot", n: p.value };
						const key = callKey(p, valueText);
						return {
							k: "call",
							key,
							node: call(p, key, argText, (a) =>
								resolveSlots(toNode(a), values),
							),
						};
					}),
				});
				return { k: "bound", node: n, out: toNode(parts), values };
			}
			case "str":
			case "slot":
				return n;
			case "seq":
				return { ...n, nodes: n.nodes.map(bind) };
			case "bound":
			case "call":
				return n;
			default:
				return { ...n, node: bind(n.node) };
		}
	};
	return bind(node);
}

/** `node` with its slots replaced by the values they stand for (a call's argument, alone). */
function resolveSlots(node: TextNode, values: readonly TextNode[]): TextNode {
	if (node.k === "slot") return values[node.n] ?? str("");
	if (node.k === "seq")
		return {
			k: "seq",
			nodes: node.nodes.map((n) => resolveSlots(n, values)),
		};
	return node;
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
	for (const p of pieces) {
		if (part && p.end - part.start > max) {
			parts.push(part);
			part = undefined;
		}
		// an empty part takes the piece in its place: a blank line starts no part
		part =
			part && part.end > part.start
				? { start: part.start, end: p.end }
				: p;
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
