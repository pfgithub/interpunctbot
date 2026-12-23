// Argument kinds made from other kinds: before a separator, selected by a keyword,
// optional, text only, or refined further.

import { escapeNoPings } from "../markup";
import {
	ArgError,
	firstAndRest,
	notFound,
	WORD,
	stringOption,
	type Arg,
	type ArgDescription,
} from "./core";
import { oneOf } from "./values";
import { fixedText } from "../i18n";

/**
 * `inner`, written before `separator` in text (`@role -> @other role`): the text up to the
 * separator is `inner`'s, the rest is the next argument's. Without the separator it's an
 * argument error on the page `page` (the command's own, which shows how to write it). On
 * slash it is `inner`.
 */
export function before<T>(
	separator: string,
	inner: Arg<T>,
	opts: { page: string },
): Arg<T> {
	const expected = () => new ArgError({ page: opts.page });
	return {
		...inner,
		fromText(text, scope) {
			const at = text.indexOf(separator);
			if (at < 0) return expected();
			const r = inner.fromText(text.slice(0, at).trim(), scope);
			if (r instanceof ArgError) return r;
			if (r.rest.trim()) return expected();
			return {
				value: r.value,
				rest: text.slice(at + separator.length).trim(),
			};
		},
	};
}

/**
 * `inner`, written after `keyword` in text (`contains hello`: the keyword in any case);
 * text without the keyword is an argument error that names the word it didn't understand
 * and the keyword. On slash it is `inner`, the
 * option's name saying what the keyword says.
 */
export function afterKeyword<T>(keyword: string, inner: Arg<T>): Arg<T> {
	return {
		...inner,
		keyword,
		fromText(text, scope) {
			const match = firstAndRest(WORD, text);
			if (!match || match[0].toLowerCase() !== keyword.toLowerCase())
				return new ArgError({
					message: (t) =>
						t.framework.args.notUnderstood(
							escapeNoPings(match?.[0] ?? ""),
							escapeNoPings(keyword),
						),
				});
			return inner.fromText(match[1], scope);
		},
	};
}

/** A tagged argument's value: which keyword was given, and its argument's value. */
type Tagged<K extends { [tag: string]: Arg<unknown> }> = {
	[T in keyof K]: {
		tag: T;
		value: K[T] extends Arg<infer V> ? V : never;
	};
}[keyof K];

/**
 * A keyword, then the argument it selects (`channel #general`, `user @someone`), for a
 * text syntax where one word decides what follows. The keyword is matched in any case and
 * errors as `oneOf`'s; the argument's own errors are its own. Text only: a command with one
 * needs `slash: false` (a slash command has one subcommand per keyword instead).
 */
export function tagged<K extends { [tag: string]: Arg<unknown> }>(opts: {
	description?: ArgDescription;
	kinds: K;
}): Arg<Tagged<K>> {
	const tags = Object.keys(opts.kinds);
	const keyword = oneOf({
		description: opts.description,
		// a keyword is text syntax: its choice is the keyword
		values: Object.fromEntries(tags.map((t) => [t, fixedText(t)])),
	});
	const kinds = new Map<string, Arg<unknown>>(Object.entries(opts.kinds));
	return {
		kind: "tagged",
		description: opts.description,
		inGuild: [...kinds.values()].some((a) => a.inGuild),
		option: stringOption,
		fromSlash: () => notFound("tagged"),
		fromText(text, scope) {
			const tag = keyword.fromText(text, scope);
			if (tag instanceof ArgError) return tag;
			const inner = kinds.get(tag.value)!.fromText(tag.rest, scope);
			if (inner instanceof ArgError) return inner;
			return {
				value: { tag: tag.value, value: inner.value } as Tagged<K>,
				rest: inner.rest,
			};
		},
	};
}

/** The argument may be left out: `undefined` then. */
export function optional<T>(inner: Arg<T>): Arg<T | undefined> {
	return {
		...inner,
		optional: true,
		option: (t) => ({ ...inner.option(t), required: false }),
		fromSlash: (value, resolved, scope) =>
			value === undefined
				? undefined
				: inner.fromSlash(value, resolved, scope),
		fromText: (text, scope) =>
			text.trim()
				? inner.fromText(text, scope)
				: { value: undefined, rest: "" },
	};
}

/**
 * An argument that may be left out before others (`ip!leaderboard 2 any%`, `ip!leaderboard
 * any%`): when the text doesn't start with one, `undefined`, and all of the text is the next
 * argument's. On slash it is `optional`.
 */
export function optionalFirst<T>(inner: Arg<T>): Arg<T | undefined> {
	const o = optional(inner);
	return {
		...o,
		fromText(text, scope) {
			const r = o.fromText(text, scope);
			return r instanceof ArgError ? { value: undefined, rest: text } : r;
		},
	};
}

/**
 * An argument only the text command takes (`undefined` in the slash command, which has no
 * such option), e.g. words that old text commands accepted and now ignore.
 */
export function textOnly<T>(inner: Arg<T>): Arg<T | undefined> {
	const o = optional(inner);
	return { ...o, textOnly: true, fromSlash: () => undefined };
}

/**
 * `inner`, then `parse` on its value: undefined refuses it as an argument error on
 * `page` (e.g. a number at the start of a word).
 */
export function refine<T, U>(
	inner: Arg<T>,
	opts: {
		parse: (value: T) => U | undefined;
		/**
		 * the docs page of every text error, the inner argument's included (default: the
		 * inner kind's not-found page, /arg/word/invalid for a word, for this error, the
		 * inner argument's own pages)
		 */
		page?: string;
	},
): Arg<U> {
	const invalid = new ArgError({
		page:
			opts.page ??
			// a word is any text: one that doesn't parse isn't missing, it's the wrong value
			(inner.kind === "word"
				? "/arg/word/invalid"
				: `/arg/${inner.kind}/not-found`),
	});
	const parse = (value: T) => opts.parse(value) ?? invalid;
	return {
		...inner,
		fromSlash(value, resolved, scope) {
			const v = inner.fromSlash(value, resolved, scope);
			return v instanceof ArgError ? v : parse(v);
		},
		fromText(text, scope) {
			const r = inner.fromText(text, scope);
			if (r instanceof ArgError) return opts.page ? invalid : r;
			const v = parse(r.value);
			return v instanceof ArgError ? v : { value: v, rest: r.rest };
		},
	};
}
