// Markdown with the pings it allows: what every text in a message value is made of.
//
// Interpolated strings are escaped, so user text can't format or link anything; trusted
// markdown goes through raw(), and only mention() with `ping: true` lets Discord notify
// anyone. A Text is a tree (text-tree.ts) until the framework puts it into what it sends
// (markdownOf).

import { slashMentionMarkdown } from "./slash-mentions";
import {
	escapeMarkdown,
	render,
	splitParts,
	str,
	type RenderOptions,
	type TextNode,
} from "./text-tree";

export { escapeMarkdown };

/** Who a message may notify. */
type Pings = {
	readonly users: readonly string[];
	readonly roles: readonly string[];
	readonly everyone: boolean;
};
const NO_PINGS: Pings = { users: [], roles: [], everyone: false };

/** Markdown with the pings it allows. Make it with markup`…`, raw() or mention(). */
export class Text {
	/** what it is made of: markdown as it is (a string), or a tree */
	readonly node: TextNode;
	constructor(
		node: TextNode | string,
		readonly pings: Pings = NO_PINGS,
	) {
		this.node = typeof node === "string" ? str(node) : node;
	}

	/** As JSON (a test's view of a response): its markdown and pings. */
	toJSON(): { markdown: string; pings: Pings } {
		return { markdown: markdownOf(this), pings: this.pings };
	}
}

// A Text is rendered where it is sent (markdownOf), never by turning it into a string. Not
// a method of the class, so lint (no-base-to-string) finds `${text}`, "" + text and joins.
Object.defineProperty(Text.prototype, "toString", {
	value(): never {
		throw new Error(
			"a Text is rendered with markdownOf, not made a string",
		);
	},
});

/** How the framework renders texts where it sends them (the tests' pseudo-locale). */
let renderOptions: RenderOptions = {};

/**
 * Render every text with `o` from now on (src/bot/catalogs.ts: the pseudo-locale); returns
 * the options it replaces.
 */
export function setRenderOptions(o: RenderOptions): RenderOptions {
	const was = renderOptions;
	renderOptions = o;
	return was;
}

/**
 * How the docs render the texts they put together (a page's text, the website's pages):
 * without the tests' pseudo-locale, except while the website is recorded
 * (src/bot/site/record.ts), when an entry's text is marked with its key.
 */
let docsRenderOptions: RenderOptions = {};

/**
 * The docs render texts with `o` from now on (src/bot/site/record.ts); returns the options it
 * replaces.
 */
export function setDocsRenderOptions(o: RenderOptions): RenderOptions {
	const was = docsRenderOptions;
	docsRenderOptions = o;
	return was;
}

/** A text's tree rendered as the docs render it (docsRenderOptions). */
export function renderDocs(node: TextNode): string {
	return render(node, docsRenderOptions);
}

/** A text's tree rendered as the framework renders what it sends. */
export function renderNode(node: TextNode): string {
	return render(node, renderOptions);
}

/**
 * A text's tree as Text again, pinging no one: one kept in a panel's state, or a part of a
 * text the code split (a page's heading and the rest).
 */
export function treeText(node: TextNode): Text {
	return new Text(node);
}

/** A Text's markdown: what Discord is sent, or what is stored. */
export function markdownOf(text: Text): string;
export function markdownOf(text: Text | undefined): string | undefined;
export function markdownOf(text: Text | undefined): string | undefined {
	return text && renderNode(text.node);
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

/**
 * `text` in parts of at most `max` characters, split at newlines (a line longer than that
 * is cut into `max`-character pieces): a message each, for a text longer than one takes.
 */
export function splitText(text: Text, max: number): Text[] {
	return splitParts(markdownOf(text), max).map(
		(_, n) => new Text({ k: "part", max, n, node: text.node }, text.pings),
	);
}

/** `a` then `b`, with the pings of both. */
export function concatText(a: Text, b: Text): Text {
	return new Text(
		{ k: "seq", nodes: [a.node, b.node] },
		mergePings(a.pings, b.pings),
	);
}

/** The bot's original markdown escaping, for what docs text puts in code (src/bot/framework/docs/helpers.ts). */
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

/** Text whose tree is plain text (a Plain's): it shows as it is (escaped). */
export function escapedText(node: TextNode): Text {
	return new Text({ k: "escape", node });
}

/** A string is plain text (escaped); a Text is kept as it is. */
export function toText(value: string | Text): Text {
	return value instanceof Text ? value : escapedText(str(value));
}

/** markup`Rolled ${n}, ${mention({ user: id, ping: false })}`: strings and numbers are escaped. */
export function markup(
	strings: TemplateStringsArray,
	...values: (string | number | Text)[]
): Text {
	let pings = NO_PINGS;
	const nodes = values.map((v) => {
		const t = toText(typeof v === "number" ? String(v) : v);
		pings = mergePings(pings, t.pings);
		return t.node;
	});
	return new Text(
		{ k: "piece", strings: [...strings], values: nodes },
		pings,
	);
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
	return new Text(
		{
			k: "seq",
			nodes: texts.flatMap((t, i) =>
				i ? [str(separator), t.node] : [t.node],
			),
		},
		texts.reduce((p, t) => mergePings(p, t.pings), NO_PINGS),
	);
}
