// The string review's drawing of a recorded message, form or command list (demo/review.ts,
// page.ts). Each text in it is a tree (src/bot/framework/text-tree.ts), each catalog text
// under its key (an `entry`), as the server made it again with the code being written: the
// page renders the trees with a mark around each entry's text (marks.ts), and each marked
// entry becomes an element the page can mark and click.
// Plain functions (tests/unit/strings/preview.test.ts); scripts/strings/contexts.mts uses
// mapShown.

import {
	segments,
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

/**
 * `tree` rendered, with a mark (marks.ts) around each catalog entry's text in it, at the
 * place `placeOf` gives its key.
 */
export function markedText(
	tree: TextNode,
	placeOf: (key: string) => number,
): string {
	let out = "";
	let open: string[] = [];
	for (const seg of segments(tree)) {
		const ids = seg.owners.flatMap((n) => (n.k === "entry" ? [n.key] : []));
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
	placeOf: (key: string) => number,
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

/** What each docs helper call ({Command|purge}: text-tree.ts HELPERS) reads as, roughly. */
const LOOSE_CALLS: Record<string, (arg: string) => string> = {
	Command: (a) => `\`ip!${a.split("|")[0]}\``,
	Example: (a) => `\`ip!${a}\``,
	Slash: (a) => `\`/${a}\``,
	Interpunct: () => "inter·punct",
	Optional: (a) => `[${a}]`,
	Required: (a) => `<${a}>`,
	Mention: (a) => a,
	Duration: (a) => `<${a || "duration"}>`,
	Emoji: (a) =>
		({ success: "✅", failure: "❌", warning: "⚠️" })[a] ?? `:${a}:`,
	Screenshot: () => "🖼️",
	CmdSummary: (a) => `- \`ip!${a}\``,
	LinkSummary: (a) => `- ${a}`,
};

/**
 * `text` with its docs helper calls ({Command|purge}) as they roughly read in Discord: for
 * a made-up example, whose calls no place bound. Unknown calls stay as written.
 */
export function bindLoosely(text: string): string {
	let out = text;
	for (let i = 0; i < 4; i++) {
		const next = out.replace(
			/\{([A-Z][A-Za-z]*)(?:\|([^{}]*))?\}/g,
			(all, fn: string, arg: string | undefined) =>
				// a welcome message's {Mention} is the member's, filled in when it's sent
				Object.hasOwn(LOOSE_CALLS, fn) && (arg || fn !== "Mention")
					? // eslint-disable-next-line local/no-proto-key-lookup -- checked with Object.hasOwn
						LOOSE_CALLS[fn]!(arg ?? "")
					: all,
		);
		if (next === out) break;
		out = next;
	}
	return out;
}

/**
 * A text's rendered markdown as a line of the list of strings: mentions as names, without
 * markdown's marks, on one line.
 */
export function previewLine(
	markdown: string,
	names: Readonly<Record<string, { name: string }>>,
): string {
	const name = (id: string, fallback: string) =>
		Object.hasOwn(names, id) ? names[id]!.name : fallback;
	return bindLoosely(markdown)
		.replace(/<@!?(\d+)>/g, (_, id: string) => `@${name(id, "someone")}`)
		.replace(/<@&(\d+)>/g, (_, id: string) => `@${name(id, "role")}`)
		.replace(/<#(\d+)>/g, (_, id: string) => `#${name(id, "channel")}`)
		.replace(/<\/([^:>]+):\d+>/g, "/$1")
		.replace(/<a?:(\w+):\d+>/g, ":$1:")
		.replace(/<t:\d+(?::\w)?>/g, "(a time)")
		.replace(/^(?:#{1,3} |-# |>>> |> )/gm, "")
		.replace(/\*\*|__|~~|\|\||\\(?=[\\*_~`|>#-])/g, "")
		.replace(/\s+/g, " ")
		.trim();
}
