// User-visible text comes from a locale's catalog (plans/framework.md, "Text and
// locales"). A catalog is a TypeScript object: plain strings, markdown made with md`…`,
// and functions for texts with values in them. Each area (the framework, every feature)
// writes its part in a strings.<locale>.ts file and adds it to the Catalog interface;
// src/bot/catalogs.ts puts the parts together, one catalog per locale.
//
// What the user sees is Plain (plain text) or Text (markdown), which only catalogs make,
// so a bare string can't reach a reply, a label or a description. Text that a user or a
// server wrote (names, saved replies) goes through userText, userPlain or userMarkdown:
// it isn't translated, and the names say so where it's used.
//
// Both are trees (text-tree.ts) until the framework renders them where it sends them
// (plainOf, markdownOf): src/bot/catalogs.ts puts each catalog text in an `entry` node
// with its key, so the string review can tell which string each part of a message is.

import { escapedText, markup, raw, renderNode, Text, toText } from "./markup";
import { str, type EntryArg, type TextNode } from "./text-tree";
import type { en as FrameworkEn } from "./strings.en";

type FrameworkStrings = typeof FrameworkEn;

/**
 * Plain text a user sees: a label, a title, a slash description, a line of an error.
 * From a catalog (a string in it), or a user's own text (userPlain). In markdown it is
 * escaped, as markup`…` escapes a string.
 */
export class Plain {
	declare private readonly plainBrand: true;
	constructor(readonly node: TextNode) {}

	/** As JSON (a test's view of a response): its text. */
	toJSON(): string {
		return plainOf(this);
	}
}

// A Plain is rendered where it is sent (plainOf), never by turning it into a string. Not a
// method of the class, so lint (no-base-to-string) finds `${plain}`, "" + plain and joins.
Object.defineProperty(Plain.prototype, "toString", {
	value(): never {
		throw new Error("a Plain is rendered with plainOf, not made a string");
	},
});

/**
 * A Plain's text: what Discord is sent (a label, a description), or what is stored. A
 * string (a user's own text, or Unlocalized) is as it is.
 */
export function plainOf(p: Plain | string): string {
	return typeof p === "string" ? p : renderNode(p.node);
}

/**
 * `p` (a Plain, or a Text as its markdown) made into other text by `fn`: the result keeps
 * `p`'s tree as its source, for the string review.
 */
export function renderedPlain(
	p: { readonly node: TextNode },
	fn: (s: string) => string,
): Plain {
	return new Plain({
		k: "rendered",
		node: p.node,
		s: fn(renderNode(p.node)),
	});
}

/** `p` as markdown that shows it as it is (escaped). */
export function plainText(p: Plain): Text {
	return escapedText(p.node);
}

/**
 * The catalogs of every locale have this shape: one property per area. The framework's is
 * here; each feature's strings file adds its own with `declare module`.
 */
export interface Catalog {
	framework: FrameworkStrings;
}

/**
 * Switches a program can turn on by augmenting this interface. With `unlocalizedText:
 * true`, bare strings are accepted where user-visible text goes (Unlocalized): the
 * framework's tests turn it on (tests/unlocalized-text.ts) to pass literals; the bot
 * doesn't, so all of its text comes from catalogs.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled in by augmentation
export interface TextOptions {}

/**
 * A bare string where user-visible text goes: `never` unless the program turns on
 * TextOptions' `unlocalizedText`. Where markdown goes it is markdown as written; where
 * plain text goes, plain text.
 */
type Unlocalized = TextOptions extends { unlocalizedText: true }
	? string
	: never;

/* eslint-disable @typescript-eslint/no-redundant-type-constituents -- Unlocalized is never
   in the bot and string in the tests */

/** Text a user sees in the place it goes: markdown, or plain text escaped as markdown. */
export type TextLike = Text | Plain | Unlocalized;

/** Plain text a user sees: a label, a title, a description. */
export type PlainLike = Plain | Unlocalized;

/** Markdown a user sees: a Text (an Unlocalized string is markdown as written). */
export type MarkdownLike = Text | Unlocalized;

/* eslint-enable @typescript-eslint/no-redundant-type-constituents */

/**
 * Text fixed in a definition (a command's docs, an argument's description, a docs page):
 * read from the catalog of the locale it is shown in, when it is shown.
 */
export type Localized<T> = (t: Catalog) => T;

/** A definition's plain text: from the catalog (a Localized), or Unlocalized. */
export type LocalizedPlain = Localized<PlainLike> | PlainLike;

/** A definition's text in the locale of `t` (an Unlocalized string as it is). */
export function localize<
	T extends
		string | readonly string[] | Text | PlainLike | readonly PlainLike[],
>(value: Localized<T> | T, t: Catalog): T {
	return typeof value === "function" ? value(t) : value;
}

/**
 * A catalog's strings as Plain; functions, Text and arrays of them are kept. (The strings
 * become Plain objects where src/bot/catalogs.ts puts the catalogs together.)
 */
type Branded<T> = T extends string
	? Plain
	: T extends Text
		? T
		: T extends (...args: never[]) => unknown
			? T
			: T extends readonly (infer E)[]
				? readonly Branded<E>[]
				: { readonly [K in keyof T]: Branded<T[K]> };

/** An area's strings: its plain strings become Plain (the object itself is unchanged). */
export function defineCatalog<T extends object>(strings: T): Branded<T> {
	return strings as Branded<T>;
}

/**
 * Markdown in a catalog: md`Slowmode in ${channel} is ${duration} now.` Values are
 * escaped (a string, a Plain or a number); a Text is kept with its pings.
 */
export function md(
	strings: TemplateStringsArray,
	...values: (string | number | Text | Plain)[]
): Text {
	return markup(
		strings,
		...values.map((v) => (v instanceof Plain ? plainText(v) : v)),
	);
}

/**
 * The catalogs with each text under its key (`autodelete.rule.sentence`), in an `entry`
 * node: a string becomes a Plain, and a function's Text or Plain result is kept under the
 * function's key, so the string review can tell which string each part of a message came
 * from (plans/string-review.md). A function's string results stay strings (its type).
 * `args`: keep what each function was given too (as EntryArg), so the string review can
 * call it again as its code is being written.
 */
export function keyedCatalog<T extends object>(
	catalog: T,
	opts: { args?: boolean } = {},
): T {
	return keyValue(catalog, "", true, opts.args ?? false) as T;
}

/**
 * `value` under `key`; `strings`: make its strings Plain (a catalog's own values); `args`:
 * keep a function's arguments.
 */
function keyValue(
	value: unknown,
	key: string,
	strings: boolean,
	args: boolean,
	given?: readonly unknown[],
	items?: readonly number[],
): unknown {
	const keyed = (node: TextNode): TextNode => ({
		k: "entry",
		key,
		node,
		...(given ? { args: given.map((a) => entryArg(a, 0)) } : {}),
		...(items ? { items } : {}),
	});
	if (typeof value === "string")
		return strings
			? new Plain(keyed({ k: "piece", strings: [value], values: [] }))
			: value;
	if (value instanceof Plain) return new Plain(keyed(value.node));
	if (value instanceof Text) return new Text(keyed(value.node), value.pings);
	if (typeof value === "function") {
		const f = value as (...args: unknown[]) => unknown;
		return (...a: unknown[]) =>
			keyValue(f(...a), key, false, args, args ? a : undefined, items);
	}
	// a list's texts are its key's (the string review numbers them: `key#2`)
	if (Array.isArray(value))
		return value.map((v, i) =>
			keyValue(v, key, strings, args, given, [...(items ?? []), i]),
		);
	if (
		typeof value === "object" &&
		value != null &&
		Object.getPrototypeOf(value) === Object.prototype
	)
		return Object.fromEntries(
			Object.entries(value).map(([k, v]) => [
				k,
				keyValue(
					v,
					key ? `${key}.${k}` : k,
					strings,
					args,
					given,
					items,
				),
			]),
		);
	return value;
}

/** How deep in lists and objects an argument is kept; deeper is `opaque`. */
const ARG_DEPTH = 4;

/** `v`, a catalog function's argument, as JSON (EntryArg). */
function entryArg(v: unknown, depth: number): EntryArg {
	if (
		typeof v === "string" ||
		typeof v === "number" ||
		typeof v === "boolean"
	)
		return v;
	if (v == null) return v === undefined ? { undefined: true } : null;
	if (v instanceof Text) return { text: v.node };
	if (v instanceof Plain) return { plain: v.node };
	if (v instanceof Date) return { date: v.toISOString() };
	if (depth < ARG_DEPTH && Array.isArray(v))
		return { list: v.map((x) => entryArg(x, depth + 1)) };
	if (
		depth < ARG_DEPTH &&
		typeof v === "object" &&
		Object.getPrototypeOf(v) === Object.prototype
	)
		return {
			object: Object.entries(v).map(
				([k, x]) => [k, entryArg(x, depth + 1)] as const,
			),
		};
	if (typeof v === "object")
		return { opaque: `a ${v.constructor?.name ?? "value"}` };
	return {
		opaque:
			typeof v === "function"
				? "a function"
				: typeof v === "bigint" || typeof v === "symbol"
					? v.toString()
					: "a value",
	};
}

/** Text a user sees, as markdown: a Plain (or an Unlocalized string) escaped. */
export function textOf(value: TextLike): Text {
	if (value instanceof Text) return value;
	if (value instanceof Plain) return plainText(value);
	return toText(value);
}

/** Plain text with values in it, in a catalog: plain`${n} rules`. Nothing is escaped. */
export function plain(
	strings: TemplateStringsArray,
	...values: (string | number | Plain)[]
): Plain {
	return new Plain({
		k: "piece",
		strings: [...strings],
		values: values.map((v) =>
			v instanceof Plain ? v.node : str(String(v)),
		),
	});
}

/** `parts` one after another with `separator` between them: "a · b · c". */
export function joinPlain(
	parts: readonly (Plain | string)[],
	separator: string,
): Plain {
	return new Plain({
		k: "seq",
		nodes: parts.flatMap((p, i) => [
			...(i ? [str(separator)] : []),
			p instanceof Plain ? p.node : str(p),
		]),
	});
}

/** A user's or a server's own text, shown as text (escaped): a name, a typed value. */
export function userText(text: string): Text {
	return escapedText(str(text));
}

/** A user's or a server's own text as plain text: a label, a select option, a name. */
export function userPlain(text: string): Plain {
	return new Plain(str(text));
}

/**
 * Markdown a server wrote and the bot shows as it is: a saved reply, a welcome message,
 * a ticket's text. Mentions in it ping nobody (the view's allowed mentions decide).
 */
export function userMarkdown(markdown: string): Text {
	return raw(markdown);
}

/**
 * A text from the code that is the same in every language: an emoji, a number, a
 * command's or a setting's name, an id. Not words: those go in the catalog.
 */
export function fixedText(text: string): Plain {
	return new Plain(str(text));
}

/** Plural forms by Intl.PluralRules' categories; `other` is required. */
export type PluralForms<T> = Partial<Record<Intl.LDMLPluralRule, T>> & {
	other: T;
};

/** The plural chooser of a locale, for its catalog: plural(n, { one: …, other: … }). */
export function pluralsOf(
	locale: string,
): <T>(n: number, forms: PluralForms<T>) => T {
	const rules = new Intl.PluralRules(locale);
	return (n, forms) => forms[rules.select(n)] ?? forms.other;
}
