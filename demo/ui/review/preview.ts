// The string review's drawing of a recorded message, form or command list (demo/review.ts,
// page.ts). What was recorded has a mark around each of the bot's strings
// (sim/string-marks.ts): the string being edited has its text replaced by the text being
// written, and each string becomes an element the page can mark and click. Plain functions
// (tests/unit/strings/preview.test.ts); scripts/strings/contexts.mts uses mapShown.

import { END, readPlace, SEP, START } from "../../../sim/string-marks.ts";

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

/** A piece of a string's text as a pattern: punctuation may be escaped where it's sent. */
function literal(s: string): string {
	return [...s]
		.map((c) => {
			const e = c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			return /[!-/:-@[-`{-~]/.test(c) ? `\\\\?${e}` : e;
		})
		.join("");
}

/** A value (`{}`), or a help reference the bot writes out (`{Command|ticket}`). */
const SLOT = /(\{\}|\{[A-Z][^{}\n]*\})/;

/**
 * `text` (with `{}` for its values) as a pattern for all of a marked string's text: each
 * `{}` a group that takes the value sent in its place.
 */
function stringPattern(text: string): RegExp {
	const body = text
		.split(SLOT)
		.map((p, i) =>
			i % 2 === 0
				? literal(p)
				: p === "{}"
					? String.raw`([\s\S]*?)`
					: String.raw`(?:[\s\S]*?)`,
		)
		.join("");
	return new RegExp(`^${body}$`, "u");
}

/** Where the marked string starting at `at` (a START) ends: its END, or the text's end. */
function closing(s: string, from: number): number {
	let depth = 1;
	for (let i = from; i < s.length; i++) {
		if (s[i] === START) depth++;
		else if (s[i] === END && --depth === 0) return i;
	}
	return s.length;
}

/**
 * `s` (a marked text) with the strings at `places`, sent as `recorded`, written as `text`:
 * the values sent in their `{}` stay. Where the sent text doesn't fit `recorded` (the code
 * changed it) or the number of `{}` differs, it is left as sent. `found`: whether the
 * string is in `s`.
 */
function replaceIn(
	s: string,
	places: ReadonlySet<number>,
	recorded: string,
	text: string,
): { out: string; found: boolean } {
	let out = "";
	let found = false;
	let i = 0;
	while (i < s.length) {
		const at = s.indexOf(START, i);
		if (at < 0) break;
		const p = readPlace(s, at + 1);
		if (!p) {
			out += s.slice(i, at + 1);
			i = at + 1;
			continue;
		}
		const end = closing(s, p.next);
		const inner = s.slice(p.next, end);
		let now: string;
		if (places.has(p.place)) {
			found = true;
			now = rewritten(inner, recorded, text) ?? inner;
		} else {
			// a string's values can hold strings too
			const r = replaceIn(inner, places, recorded, text);
			found ||= r.found;
			now = r.out;
		}
		out += s.slice(i, p.next) + now + (end < s.length ? END : "");
		i = end + 1;
	}
	return { out: out + s.slice(i), found };
}

/** A marked string's sent text written as `text`, or undefined if it can't be. */
function rewritten(
	inner: string,
	recorded: string,
	text: string,
): string | undefined {
	const pieces = text.split("{}");
	if (pieces.length !== recorded.split("{}").length) return undefined;
	const m = stringPattern(recorded).exec(inner);
	if (!m) return undefined;
	return pieces.map((piece, i) => piece + (m[i + 1] ?? "")).join("");
}

/**
 * `payload` with the string at `places`, sent as `recorded`, written as `text` (in every
 * marked place it is); `found`: whether it is there.
 */
export function replaceString<T>(
	payload: T,
	places: ReadonlySet<number>,
	recorded: string,
	text: string,
): { payload: T; found: boolean } {
	let found = false;
	const out = mapShown(payload, (s) => {
		const r = replaceIn(s, places, recorded, text);
		found ||= r.found;
		return r.out;
	}) as T;
	return { payload: out, found };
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
