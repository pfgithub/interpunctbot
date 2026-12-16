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

import { escapeMarkdown, markup, raw, Text } from "./markup";
import type { en as FrameworkEn } from "./strings.en";

type FrameworkStrings = typeof FrameworkEn;

declare const plainBrand: unique symbol;

/**
 * Plain text a user sees: a label, a title, a slash description, a line of an error.
 * From a catalog (a string in it), or a user's own text (userPlain). In markdown it is
 * escaped, as markup`…` escapes a string.
 */
export type Plain = string & { readonly [plainBrand]: true };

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
export function localize<T extends string | readonly string[] | Text>(
	value: Localized<T> | T,
	t: Catalog,
): T {
	return typeof value === "function" ? value(t) : value;
}

/** A catalog's strings as Plain; functions, Text and arrays of them are kept. */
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
export const md: (
	strings: TemplateStringsArray,
	...values: (string | number | Text)[]
) => Text = markup;

/** Plain text with values in it, in a catalog: plain`${n} rules`. Nothing is escaped. */
export function plain(
	strings: TemplateStringsArray,
	...values: (string | number)[]
): Plain {
	let text = strings[0]!;
	values.forEach((v, i) => (text += String(v) + strings[i + 1]!));
	return text as Plain;
}

/** A user's or a server's own text, shown as text (escaped): a name, a typed value. */
export function userText(text: string): Text {
	return new Text(escapeMarkdown(text));
}

/** A user's or a server's own text as plain text: a label, a select option, a name. */
export function userPlain(text: string): Plain {
	return text as Plain;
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
	return text as Plain;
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
