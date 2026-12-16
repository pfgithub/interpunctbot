// Markdown with the pings it allows: what every text in a message value is made of.
//
// Interpolated strings are escaped, so user text can't format or link anything; trusted
// markdown goes through raw(), and only mention() with `ping: true` lets Discord notify
// anyone.

import { slashMentionMarkdown } from "./slash-mentions";

/** Who a message may notify. */
type Pings = {
	readonly users: readonly string[];
	readonly roles: readonly string[];
	readonly everyone: boolean;
};
const NO_PINGS: Pings = { users: [], roles: [], everyone: false };

/** Markdown with the pings it allows. Make it with markup`…`, raw() or mention(). */
export class Text {
	constructor(
		readonly markdown: string,
		readonly pings: Pings = NO_PINGS,
	) {}
}

/** Backslash-escapes what Discord would read as markdown, mentions or links. */
export function escapeMarkdown(text: string): string {
	return text
		.replace(/[\\*_~`|<[\]]/g, "\\$&")
		.replace(/^([#>+-]|\d+\.)/gm, "\\$1");
}

/** Whom either may ping. */
export function mergePings(a: Pings, b: Pings): Pings {
	if (b === NO_PINGS) return a;
	if (a === NO_PINGS) return b;
	return {
		users: [...new Set([...a.users, ...b.users])],
		roles: [...new Set([...a.roles, ...b.roles])],
		everyone: a.everyone || b.everyone,
	};
}

/** Discord's timestamp of `seconds` since 1970 in a style ("R": "in a minute"), shown in the reader's time zone and words. */
export function timestamp(
	seconds: number,
	style?: "t" | "T" | "d" | "D" | "f" | "F" | "R",
): Text {
	return new Text(`<t:${seconds}${style ? ":" + style : ""}>`);
}

/** `a` then `b`, with the pings of both. */
export function concatText(a: Text, b: Text): Text {
	return new Text(a.markdown + b.markdown, mergePings(a.pings, b.pings));
}

/** The bot's original markdown escaping, for docs text (src/bot/framework/docs/markup/). */
export function escapeDocsText(text: string): string {
	return text.replace(/(\*|_|`|~|\\|<|>|\[|\]|"|'|\(|\)|:)/g, "\\$1");
}

/**
 * escapeDocsText that also breaks up "everyone" and "here" with a zero-width space, so
 * the text can't ping (`<` is escaped too, so a mention stays text). For user text in
 * texts that must stay as they were: role names in permission and argument errors, names
 * members chose.
 */
export function escapeNoPings(text: string): string {
	return escapeDocsText(text)
		.replace(/everyone/g, "every\u200bone")
		.replace(/here/g, "he\u200bre");
}

/** A string is plain text (escaped); a Text is kept as it is. */
export function toText(value: string | Text): Text {
	return value instanceof Text ? value : new Text(escapeMarkdown(value));
}

/** markup`Rolled ${n}, ${mention({ user: id, ping: false })}`: strings and numbers are escaped. */
export function markup(
	strings: TemplateStringsArray,
	...values: (string | number | Text)[]
): Text {
	// a template has one more string than values, so at least one
	let markdown = strings[0]!;
	let pings = NO_PINGS;
	values.forEach((v, i) => {
		const t = toText(typeof v === "number" ? String(v) : v);
		markdown += t.markdown + strings[i + 1]!;
		pings = mergePings(pings, t.pings);
	});
	return new Text(markdown, pings);
}

/** Markdown from the code (never user text): not escaped, pings nobody. */
export function raw(markdown: string): Text {
	return new Text(markdown);
}

/** A user or role mention; it notifies them only with `ping: true`. */
export function mention(
	m: ({ user: string } | { role: string }) & { ping: boolean },
): Text {
	if ("user" in m)
		return new Text(
			`<@${m.user}>`,
			m.ping ? { ...NO_PINGS, users: [m.user] } : NO_PINGS,
		);
	return new Text(
		`<@&${m.role}>`,
		m.ping ? { ...NO_PINGS, roles: [m.role] } : NO_PINGS,
	);
}

/**
 * A slash command, e.g. slashMention("ticket welcome"): Discord shows it as a clickable
 * mention that fills in the user's message box. Until this process knows the command's
 * id (src/bot/framework/slash-mentions.ts) it is the command in code style, `/ticket welcome`.
 */
export function slashMention(path: string): Text {
	return new Text(slashMentionMarkdown(path));
}

/** A channel mention (it notifies nobody). */
export function channelMention(id: string): Text {
	return new Text(`<#${id}>`);
}

/** Texts one after another with `separator` between them (no words: a line break, a space). */
export function joinText(
	texts: readonly Text[],
	separator: "" | " " | "\n" | "\n\n",
): Text {
	let joined = new Text("");
	texts.forEach((t, i) => {
		joined = concatText(
			i ? concatText(joined, new Text(separator)) : joined,
			t,
		);
	});
	return joined;
}
