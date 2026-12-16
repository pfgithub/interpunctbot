// The string review's live preview (npm run strings:review, demo/review.ts): a recorded
// message, form or command list with one string's text replaced by the text being
// written, and that text marked. Plain functions (tests/unit/strings/preview.test.ts);
// scripts/strings/contexts.mts uses mapShown to read what a recording shows.

/** Around the string's text in a payload, for markHtml to turn into <mark>. */
export const MARK_START = "";
export const MARK_END = "";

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

/** A string with no values this short is found only as a line of its own ("Cancel"). */
const SHORT = 25;

/** A piece of a string's text as a pattern: punctuation may be escaped where it is sent (help pages escape markdown and more). */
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

/** Before a short text on its line: markdown, emoji and mentions ("<:error:0> Cancel"). */
const LINE_START = String.raw`(?<=(?:^|\n)(?:[^\p{L}\p{N}\n]|<[^>\n]*>)*)`;
const LINE_END = String.raw`(?=(?:[^\p{L}\p{N}\n]|<[^>\n]*>)*(?:$|\n))`;

/**
 * Where `text` (with `{}` for its values) is in sent text: each `{}` a group that takes the
 * value sent in its place. Undefined for a text with nothing but values.
 */
export function stringPattern(text: string): RegExp | undefined {
	const parts = text.trim().split(SLOT);
	if (!parts.some((p, i) => i % 2 === 0 && p.trim())) return undefined;
	let body = parts
		.map((p, i) =>
			i % 2 === 0
				? literal(p)
				: p === "{}"
					? String.raw`([\s\S]*?)`
					: String.raw`(?:[\s\S]*?)`,
		)
		.join("");
	const word = /[\p{L}\p{N}]/u;
	// a short text ("Cancel") is found only as a line of its own, not inside a sentence
	if (parts.length === 1 && text.length < SHORT)
		body = LINE_START + body + LINE_END;
	else {
		if (word.test(text.trim()[0] ?? ""))
			body = String.raw`(?<![\p{L}\p{N}])` + body;
		if (word.test(text.trim().at(-1) ?? ""))
			body += String.raw`(?![\p{L}\p{N}])`;
	}
	return new RegExp(body, "gu");
}

/** A long text's first sentence, which is sent alone where it's a summary (a command's). */
function firstSentence(text: string): string | undefined {
	return /^([\s\S]{20,}?[.!?])\s+\S/.exec(text.trim())?.[1];
}

/**
 * The texts to look for, in order, each with what takes its place: the text, then its
 * first sentence.
 */
export function stringVariants(
	recorded: string,
	text: string,
): [string, string][] {
	const out: [string, string][] = [[recorded.trim(), text.trim()]];
	const first = firstSentence(recorded);
	if (first) out.push([first, firstSentence(text) ?? text.trim()]);
	return out;
}

/**
 * `payload` with `recorded` (the string's text when it was sent) replaced by `text`,
 * between MARK_START and MARK_END; `found` says whether it was there. With a different
 * number of `{}` the values can't be placed: the recorded text is only marked.
 */
export function replaceString<T>(
	payload: T,
	recorded: string,
	text: string,
): { payload: T; found: boolean } {
	for (const [was, now] of stringVariants(recorded, text)) {
		const pattern = stringPattern(was);
		if (!pattern) continue;
		const pieces = now.split("{}");
		const fits = pieces.length === was.split("{}").length;
		let found = false;
		const out = mapShown(payload, (s) =>
			s.replace(pattern, (all: string, ...rest: unknown[]) => {
				found = true;
				if (!fits) return MARK_START + all + MARK_END;
				const values = rest.slice(0, pieces.length - 1) as string[];
				return (
					MARK_START +
					pieces.map((p, i) => p + (values[i] ?? "")).join("") +
					MARK_END
				);
			}),
		) as T;
		if (found) return { payload: out, found };
	}
	return { payload, found: false };
}

/**
 * HTML drawn from a marked payload, with the marks as <mark> elements: in text only (out
 * of attributes), closed and opened again around tags so each stays inside one element.
 */
export function markHtml(html: string): string {
	let open = false;
	return html
		.split(/(<[^>]*>)/)
		.map((part) => {
			if (part.startsWith("<"))
				return part.replaceAll(MARK_START, "").replaceAll(MARK_END, "");
			let out = open ? "<mark>" : "";
			for (const c of part) {
				if (c === MARK_START) {
					if (!open) out += "<mark>";
					open = true;
				} else if (c === MARK_END) {
					if (open) out += "</mark>";
					open = false;
				} else out += c;
			}
			return open ? out + "</mark>" : out;
		})
		.join("")
		.replace(/<mark><\/mark>/g, "");
}
