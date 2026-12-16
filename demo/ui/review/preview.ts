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

/** A value (`${name}`), or a help reference the bot writes out (`{Command|ticket}`). */
const SLOT = /(\$\{[^}]*\}|\{[A-Z][^{}\n]*\})/;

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

/**
 * `text` (with `${name}` for its values) as a pattern for all of a marked string's text:
 * each value and each help reference a group that takes what was sent in its place.
 */
function stringPattern(text: string): RegExp {
	const body = text
		.split(SLOT)
		.map((p, i) => (i % 2 === 0 ? literal(p) : String.raw`([\s\S]*?)`))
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
 * the values sent stay, where `text` has them. Where the sent text doesn't fit `recorded`
 * (the code changed it) or `text` doesn't have the same values, it is left as sent. `found`: whether the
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

/**
 * A marked string's sent text written as `text`, or undefined if it can't be (`text`
 * doesn't have the same values): each value and each help reference takes what was sent
 * for the same one in `recorded` (a help reference new in `text` shows as written).
 */
function rewritten(
	inner: string,
	recorded: string,
	text: string,
): string | undefined {
	if (text === recorded) return inner;
	const m = stringPattern(recorded).exec(inner);
	if (!m) return undefined;
	// what was sent for each value and reference, by how it is written, in order
	const sent = new Map<string, string[]>();
	recorded
		.split(SLOT)
		.filter((_, i) => i % 2 === 1)
		.forEach((slot, i) =>
			sent.set(slot, [...(sent.get(slot) ?? []), m[i + 1] ?? ""]),
		);
	let out = "";
	for (const [i, part] of text.split(SLOT).entries()) {
		if (i % 2 === 0) {
			out += part;
			continue;
		}
		const was = sent.get(part)?.shift();
		if (was !== undefined) out += was;
		else if (part.startsWith("$")) return undefined;
		else out += part;
	}
	// a text without one of its values can't be saved: show what was sent
	for (const [slot, left] of sent)
		if (slot.startsWith("$") && left.length) return undefined;
	return out;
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
