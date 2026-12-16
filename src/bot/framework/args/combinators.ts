// Argument kinds made from other kinds: before a separator, selected by a keyword,
// optional, text only, or refined further.

import {
	ArgError,
	notFound,
	stringOption,
	type Arg,
	type ArgDescription,
} from "./core";
import { oneOf } from "./values";
import { fixedText, type LocalizedPlain } from "../i18n";

/**
 * `inner`, written before `separator` in text (`@role -> @other role`): the text up to the
 * separator is `inner`'s, the rest is the next argument's. Without the separator it's an
 * argument error on the page `page` (the command's own, which shows how to write it). On
 * slash it is `inner`.
 */
export function before<T, P>(
	separator: string,
	inner: Arg<T, P>,
	opts: { page: string },
): Arg<T, P> {
	const expected = () =>
		new ArgError((t) => t.framework.args.expected(separator), {
			page: opts.page,
		});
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
	description: ArgDescription;
	kinds: K;
}): Arg<Tagged<K>> {
	const tags = Object.keys(opts.kinds);
	// the tagged value is what each kind parses; a kind that resolves would skip its resolve
	for (const [tag, a] of Object.entries(opts.kinds))
		if (a.resolve)
			throw new Error(
				`tagged: ${tag} (${a.kind}) resolves after parsing`,
			);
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
		option: stringOption(opts.description),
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
export function optional<T, P>(
	inner: Arg<T, P>,
): Arg<T | undefined, P | undefined> {
	return {
		...inner,
		resolve:
			inner.resolve && ((parsed, ctx) => inner.resolve!(parsed!, ctx)),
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
 * An argument only the text command takes (`undefined` in the slash command, which has no
 * such option), e.g. words that old text commands accepted and now ignore.
 */
export function textOnly<T, P>(
	inner: Arg<T, P>,
): Arg<T | undefined, P | undefined> {
	const o = optional(inner);
	return { ...o, textOnly: true, fromSlash: () => undefined };
}

/**
 * `inner`, then `parse` on its value: undefined refuses it as an argument error with the
 * message `error` (e.g. a number at the start of a word).
 */
export function refine<T, U>(
	inner: Arg<T>,
	opts: {
		parse: (value: T) => U | undefined;
		error: LocalizedPlain;
		/**
		 * the docs page of every text error, the inner argument's included (default: the
		 * inner kind's not-found page for this error, the inner argument's own pages)
		 */
		page?: string;
	},
): Arg<U> {
	if (inner.resolve)
		throw new Error(`refine: ${inner.kind} resolves after parsing`);
	const invalid = new ArgError(opts.error, {
		page: opts.page ?? `/arg/${inner.kind}/not-found`,
	});
	const parse = (value: T) => opts.parse(value) ?? invalid;
	return {
		...inner,
		// refines what parsing gives; a kind that resolves isn't refined
		resolve: undefined,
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
