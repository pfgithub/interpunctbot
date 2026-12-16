// Marks around the bot's strings, for the string review (plans/string-review.md):
// `npm run strings:record` builds the bot with each user-facing string wrapped as
// START, its place's number (as DIGITS), SEP, the text, END (scripts/strings/marked-build.mts).
// The fake Discord takes them out of what it is sent, so the tests see the plain text, and
// records what it was sent with them (fake-discord/record.ts); the review page reads them to
// know exactly which string each part of a message is (demo/ui/review/).
// Imports nothing: the review page loads it as it is.

export const START = "";
export const SEP = "";
export const END = "";
/** 0–9 */
const DIGIT0 = 0xe020;

/** The marks' characters. */
const ANY_MARK = /[--]/g;

/** `text` marked as the string at place `place`. */
export function marked(place: number, text: string): string {
	return (
		START +
		[...String(place)]
			.map((d) => String.fromCharCode(DIGIT0 + Number(d)))
			.join("") +
		SEP +
		text +
		END
	);
}

/** The place a START's digits name, from just after the START. */
export function readPlace(
	text: string,
	at: number,
): { place: number; next: number } | undefined {
	let n = "";
	let i = at;
	for (; i < text.length; i++) {
		const c = text.charCodeAt(i);
		if (c >= DIGIT0 && c <= DIGIT0 + 9) n += String(c - DIGIT0);
		else break;
	}
	if (!n || text[i] !== SEP) return undefined;
	return { place: Number(n), next: i + 1 };
}

/** `v` with every string's marks taken out (deeply), as the tests should see it. */
export function stripMarks<T>(v: T): T {
	if (typeof v === "string")
		return (
			v.includes(START) || v.includes(END) ? v.replace(ANY_MARK, "") : v
		) as T;
	if (Array.isArray(v)) return v.map(stripMarks) as T;
	if (typeof v === "object" && v != null) {
		let changed = false;
		const out: Record<string, unknown> = {};
		for (const [k, x] of Object.entries(v)) {
			const s = stripMarks(x);
			if (s !== x) changed = true;
			out[k] = s;
		}
		return (changed ? out : v) as T;
	}
	return v;
}

/** A marked string in a text: its place and where its text is (without the marks). */
export type Span = { place: number; start: number; end: number };

/**
 * A text's marks read out: the text without them, and each marked string in it (inner ones
 * too). A string whose END is missing (cut off) runs to the end; `broken` counts them.
 */
export function readMarks(text: string): {
	text: string;
	spans: Span[];
	broken: number;
} {
	let out = "";
	const spans: Span[] = [];
	const open: Span[] = [];
	let broken = 0;
	for (let i = 0; i < text.length;) {
		const c = text[i]!;
		if (c === START) {
			const p = readPlace(text, i + 1);
			if (p) {
				open.push({ place: p.place, start: out.length, end: -1 });
				i = p.next;
				continue;
			}
		} else if (c === END) {
			const s = open.pop();
			if (s) spans.push({ ...s, end: out.length });
			i++;
			continue;
		}
		if (/[--]/.test(c)) {
			i++;
			continue;
		}
		out += c;
		i++;
	}
	for (const s of open) {
		spans.push({ ...s, end: out.length });
		broken++;
	}
	return {
		text: out,
		spans: spans.sort((a, b) => a.start - b.start),
		broken,
	};
}

/** `text` with an END added for each string whose END is missing (cut off by the code). */
export function closeMarks(text: string): string {
	let open = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === START && readPlace(text, i + 1)) open++;
		else if (text[i] === END && open > 0) open--;
	}
	return text + END.repeat(open);
}
