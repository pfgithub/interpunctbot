// The docs markup: text with {Function|argument|…} calls (an argument may hold more calls),
// and `\` to take the next character as text. parseMarkup reads it once into a tree, which
// each renderer (discord.ts, plain.ts, ../site/markup.ts) evaluates with renderMarkup.

type Token =
	| { type: "text"; text: string }
	| { type: "lbracket" }
	| { type: "rbracket" }
	| { type: "argseparator" };

function tokenize(markup: string): Token[] {
	const tokens: Token[] = [];
	let current: Token | undefined;
	let escape = false;
	const push = () => current && tokens.push(current);
	const text = (char: string) => {
		if (current?.type === "text") current.text += char;
		else {
			push();
			current = { type: "text", text: char };
		}
	};
	for (let i = 0; i < markup.length; i++) {
		const char = markup.charAt(i);
		if (escape) {
			text(char);
			escape = false;
		} else if (char === "{") {
			push();
			current = { type: "lbracket" };
		} else if (char === "}") {
			push();
			current = { type: "rbracket" };
		} else if (char === "|") {
			push();
			current = { type: "argseparator" };
		} else if (char === "\\") {
			escape = true;
		} else text(char);
	}
	if (escape) throw new Error("A \\ at the end escapes nothing");
	push();
	return tokens;
}

/** Text, or a call of a markup function with its arguments (each a list of nodes). */
type MarkupNode = string | MarkupCall;
type MarkupCall = { fn: string; args: MarkupNode[][] };

const parsed = new Map<string, MarkupNode[]>();

/** The markup as a tree (cached: docs texts are rendered many times). Throws if it's malformed. */
function parseMarkup(markup: string): MarkupNode[] {
	const cached = parsed.get(markup);
	if (cached) return cached;
	const tokens = tokenize(markup);
	const home: MarkupNode[] = [];
	// the open calls, innermost last; each adds to its last argument
	const open: MarkupCall[] = [];
	const target = (): MarkupNode[] => {
		const call = open[open.length - 1];
		// a call takes text or a nested call only after an argseparator (its lbracket
		// checks what follows the name), so it has an argument here
		return call ? call.args[call.args.length - 1]! : home;
	};
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i]!;
		if (token.type === "lbracket") {
			const name = tokens[++i];
			if (name?.type !== "text")
				throw new Error("Expected [text], got [" + name?.type + "]");
			const next = tokens[i + 1];
			if (
				!next ||
				(next.type !== "rbracket" && next.type !== "argseparator")
			)
				throw new Error(
					"Expected [rbracket] or [argseparator] but got [" +
						(next?.type || "EOF") +
						"]",
				);
			open.push({ fn: name.text, args: [] });
		} else if (token.type === "rbracket") {
			const call = open.pop();
			if (!call)
				throw new Error("Found [rbracket] in invalid position home");
			target().push(call);
		} else if (token.type === "argseparator") {
			const call = open[open.length - 1];
			if (!call)
				throw new Error(
					"Found [argseparator] in invalid position home",
				);
			call.args.push([]);
		} else target().push(token.text);
	}
	if (open.length) throw new Error("Not all brackets exited before eof.");
	parsed.set(markup, home);
	return home;
}

/**
 * A rendered argument: `raw` is its text as written (with the calls in it rendered), `safe`
 * the same with the text escaped by the renderer's `text`.
 */
export type MarkupArg = { raw: string; safe: string };

export type Renderer = {
	/** a run of plain text, escaped for the target (it goes into `safe`) */
	text(raw: string): string;
	/** a call; its result goes into both `raw` and `safe` */
	call(fn: string, args: MarkupArg[]): string;
};

/** Renders markup: the whole text as `raw` and as `safe` (see MarkupArg). */
export function renderMarkup(markup: string, renderer: Renderer): MarkupArg {
	const render = (nodes: MarkupNode[]): MarkupArg => {
		const out: MarkupArg = { raw: "", safe: "" };
		for (const node of nodes) {
			if (typeof node === "string") {
				out.raw += node;
				out.safe += renderer.text(node);
			} else {
				const result = renderer.call(node.fn, node.args.map(render));
				out.raw += result;
				out.safe += result;
			}
		}
		return out;
	};
	return render(parseMarkup(markup));
}
