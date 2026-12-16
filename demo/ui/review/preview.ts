// The string review's drawing of a recorded message, form or command list (demo/review.ts,
// page.ts). Each text in it was recorded as its tree (src/bot/framework/text-tree.ts), with
// the catalog string each part is (scripts/strings/trees.mts): the page renders the trees
// again, the string being edited written as the text being typed, with a mark around each
// string (marks.ts), and each marked string becomes an element the page can mark and click.
// Plain functions (tests/unit/strings/preview.test.ts); scripts/strings/contexts.mts uses
// mapShown.

import {
	segments,
	type RenderOptions,
	type TextNode,
} from "../../../src/bot/framework/text-tree.ts";
import { END, openMark, readPlace, SEP, START } from "./marks.ts";

/** Keys whose strings never show: ids, urls, file names, select values. */
const NOT_SHOWN = new Set([
	"custom_id",
	"id",
	"url",
	"proxy_url",
	"application_id",
	"channel_id",
	"guild_id",
	"timestamp",
	"filename",
	"default_member_permissions",
	"version",
	"value",
	"emoji",
]);

/** `v` with each string a user sees replaced by `fn` of it. */
export function mapShown(
	v: unknown,
	fn: (s: string) => string,
	key = "",
): unknown {
	if (NOT_SHOWN.has(key)) return v;
	if (typeof v === "string") return fn(v);
	if (Array.isArray(v)) return v.map((x) => mapShown(x, fn, key));
	if (typeof v === "object" && v != null)
		return Object.fromEntries(
			Object.entries(v).map(([k, x]) => [k, mapShown(x, fn, k)]),
		);
	return v;
}

/** The names of a string's values (`${name}`), in the order of its text. */
export function slotsOf(text: string): string[] {
	return [...text.matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1]!);
}

/**
 * `text` cut at its values (`${name}`, a name of `labels`): the text between them, and
 * for each value the index in `labels` of the one it is. Each label is used as many times
 * as it is in `labels`; throws, saying why, if the text has another value or misses one.
 */
export function splitSlots(
	text: string,
	labels: string[],
): { pieces: string[]; order: number[] } {
	const unused = labels.map((l, i) => ({ l, i }));
	// the longest first, so `${s.who}` isn't read as `${s}`
	const known = [...new Set(labels)].sort((a, b) => b.length - a.length);
	const pieces: string[] = [];
	const order: number[] = [];
	let piece = "";
	const named = (ls: { l: string }[]) =>
		ls.map(({ l }) => "${" + l + "}").join(", ");
	for (let at = 0; at < text.length;) {
		if (!text.startsWith("${", at)) {
			piece += text[at];
			at++;
			continue;
		}
		const label = known.find((l) => text.startsWith(l + "}", at + 2));
		if (label === undefined) {
			const close = text.indexOf("}", at);
			throw new Error(
				`${close < 0 ? text.slice(at) : text.slice(at, close + 1)} isn't one of the values (${named(unused.length ? unused : labels.map((l) => ({ l })))})`,
			);
		}
		const slot = unused.findIndex((u) => u.l === label);
		if (slot < 0)
			throw new Error(
				`the text has \${${label}} more times than the code has it`,
			);
		order.push(unused[slot]!.i);
		unused.splice(slot, 1);
		pieces.push(piece);
		piece = "";
		at += label.length + 3;
	}
	pieces.push(piece);
	if (unused.length)
		throw new Error(
			`the text needs every value: ${named(unused)} is missing`,
		);
	return { pieces, order };
}

/** A string being written: its id, its text as recorded and the text typed. */
export type Edit = { id: string; recorded: string; text: string };

/**
 * How to render a tree with `edit`'s string written as typed: its values stay, where the
 * typed text has them. A text that doesn't have the same values renders as recorded.
 */
export function editOptions(edit: Edit | undefined): RenderOptions {
	if (!edit || edit.text === edit.recorded) return {};
	let split: ReturnType<typeof splitSlots> | undefined;
	try {
		split = splitSlots(edit.text, slotsOf(edit.recorded));
	} catch {
		return {};
	}
	const { pieces, order } = split;
	return {
		piece: (p) =>
			p.id === edit.id && p.values.length === order.length
				? { strings: pieces, values: order.map((i) => p.values[i]!) }
				: undefined,
		str: (n) => (n.id === edit.id && !order.length ? edit.text : undefined),
	};
}

/**
 * `tree` rendered with `o`, with a mark (marks.ts) around each catalog string in it, at the
 * place `placeOf` gives its id.
 */
export function markedText(
	tree: TextNode,
	o: RenderOptions,
	placeOf: (id: string) => number,
): string {
	let out = "";
	let open: string[] = [];
	for (const seg of segments(tree, o)) {
		const ids = seg.owners.flatMap((n) =>
			(n.k === "piece" || n.k === "str") && n.id ? [n.id] : [],
		);
		let same = 0;
		while (same < open.length && open[same] === ids[same]) same++;
		out += END.repeat(open.length - same);
		out += ids
			.slice(same)
			.map((id) => openMark(placeOf(id)))
			.join("");
		open = ids;
		out += seg.text;
	}
	return out + END.repeat(open.length);
}

/** `payload` with the text at each path of `trees` rendered again, marked (markedText). */
export function withTrees<T>(
	payload: T,
	trees: readonly { path: readonly (string | number)[]; tree: TextNode }[],
	o: RenderOptions,
	placeOf: (id: string) => number,
): T {
	const out = structuredClone(payload) as unknown;
	/** `v`'s own field `key` (a recorded path: never Object.prototype's) */
	const step = (v: unknown, key: string | number): unknown =>
		typeof v === "object" && v != null && Object.hasOwn(v, key)
			? // eslint-disable-next-line local/no-proto-key-lookup -- checked with Object.hasOwn
				(v as Record<string | number, unknown>)[key]
			: undefined;
	for (const { path, tree } of trees) {
		const at = path.slice(0, -1).reduce(step, out);
		const last = path.at(-1);
		if (last !== undefined && typeof step(at, last) === "string")
			(at as Record<string | number, unknown>)[last] = markedText(
				tree,
				o,
				placeOf,
			);
	}
	return out as T;
}

const MARKS = "[\\uE010-\\uE012\\uE020-\\uE029]*";
/** What markdown needs at a line's start: the marks move after it. */
const LINE_START = new RegExp(
	`(^|\\n)(${MARKS})(#{1,3} |-# |>>> |> |[-*] |\\d+\\. )`,
	"g",
);

/** A marked text as markdown reads it: marks at a line's start after its `#`, `- `, `> `. */
export function liftMarks(s: string): string {
	return s.replace(LINE_START, "$1$3$2");
}

/**
 * HTML drawn from a marked payload, with each marked string as a
 * `<span class="str" data-place>` (`str current` for `current`'s): in text only (out of
 * attributes), closed and opened again around tags so each stays inside one element.
 */
export function marksToHtml(
	html: string,
	current: ReadonlySet<number>,
): string {
	const open: number[] = [];
	const tag = (place: number) =>
		`<span class="str${current.has(place) ? " current" : ""}" data-place="${place}">`;
	return html
		.split(/(<[^>]*>)/)
		.map((part) => {
			if (part.startsWith("<")) return part.replace(/[--]/g, "");
			let out = open.map(tag).join("");
			for (let i = 0; i < part.length; i++) {
				const c = part[i]!;
				if (c === START) {
					const p = readPlace(part, i + 1);
					if (p) {
						open.push(p.place);
						out += tag(p.place);
						i = p.next - 1;
					}
				} else if (c === END) {
					if (open.pop() !== undefined) out += "</span>";
				} else if (c === SEP || /[-]/.test(c)) continue;
				else out += c;
			}
			return out + "</span>".repeat(open.length);
		})
		.join("")
		.replace(/<span class="[^"]*" data-place="\d+"><\/span>/g, "");
}
