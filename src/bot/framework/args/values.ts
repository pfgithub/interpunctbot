// Arguments that are plain values typed as words: a word, a name, the rest of the message,
// one of a few words, a number, a duration.

import * as d from "discord-api-types/v10";
import { durationFromSlash, durationFromText } from "../duration";
import { escapeNoPings } from "../markup";
import { keysOf } from "../../../lib/safekeys";
import {
	ArgError,
	firstAndRest,
	notFound,
	slashString,
	stringOption,
	WORD,
	type Arg,
	type Autocomplete,
} from "./core";

/** One word (the whole option value on slash). */
export function word(opts: {
	description: string;
	/** suggestions while the slash option is typed (e.g. a rule id from the database) */
	autocomplete?: Autocomplete;
}): Arg<string> {
	return {
		kind: "word",
		description: opts.description,
		inGuild: false,
		option: () => ({
			...stringOption(opts.description)(),
			autocomplete: opts.autocomplete !== undefined,
		}),
		autocomplete: opts.autocomplete,
		fromSlash: (value) => slashString(value) ?? notFound("word"),
		fromText(text) {
			const match = firstAndRest(WORD, text);
			return match
				? { value: match[0], rest: match[1] }
				: notFound("word");
		},
	};
}

/**
 * A name that may have spaces: text in backticks (`` `my command` ``), or else one word.
 * The backticks count only when text follows them on the same line, and
 * text in them that markdown would change is refused. On slash, the option as typed.
 */
export function backtick(opts: { description: string }): Arg<string> {
	return {
		kind: "backtick",
		description: opts.description,
		inGuild: false,
		option: stringOption(opts.description),
		fromSlash(value) {
			const v = slashString(value);
			return v?.trim() ? v : notFound("backtick");
		},
		fromText(text) {
			if (!text.trim()) return notFound("backtick");
			const quoted = firstAndRest(/^`(.+?)`(.+)$/, text);
			if (!quoted) {
				const match = firstAndRest(WORD, text);
				return match
					? { value: match[0], rest: match[1] }
					: notFound("backtick");
			}
			const [inside, rest] = quoted;
			if (escapeNoPings(inside) !== inside)
				return new ArgError("markdown in the backticks", {
					page: "/arg/backtick/unsafe",
				});
			return { value: inside.trim(), rest: rest.trim() };
		},
	};
}

/** The rest of the message: must be the last argument. */
export function words(opts: {
	description: string;
	/** suggestions while the slash option is typed */
	autocomplete?: Autocomplete;
}): Arg<string> {
	return {
		kind: "words",
		takesRest: true,
		description: opts.description,
		inGuild: false,
		option: () => ({
			...stringOption(opts.description)(),
			autocomplete: opts.autocomplete !== undefined,
		}),
		autocomplete: opts.autocomplete,
		fromSlash: (value) => slashString(value) ?? "",
		fromText: (text) => ({ value: text.trim(), rest: "" }),
	};
}

/**
 * One of a few words, in any case on text. `values` maps each value to its name in the
 * slash command's choices. `noSpace`: in text, the value may run into what follows (`<10m`
 * is `<`, then `10m`).
 */
export function oneOf<T extends string>(opts: {
	description: string;
	values: { readonly [value in T]: string };
	noSpace?: true;
}): Arg<T> {
	const values = keysOf(opts.values);
	const find = (typed: string) =>
		values.find((v) => v.toLowerCase() === typed.toLowerCase());
	const expected = (got?: string) =>
		new ArgError("expected " + values.join(" | "), {
			page: "/arg/enum/not-found",
			details:
				"Expected " +
				values.map(escapeNoPings).join(" | ") +
				(got === undefined ? "" : ", got " + escapeNoPings(got)),
		});
	return {
		kind: "enum",
		description: opts.description,
		inGuild: false,
		option: () => ({
			...stringOption(opts.description)(),
			choices: values.map((value) => ({
				name: opts.values[value],
				value,
			})),
		}),
		fromSlash(value) {
			const v = slashString(value);
			return (v !== undefined && find(v)) || expected(v);
		},
		fromText(text) {
			if (opts.noSpace) {
				const typed = text.trimStart();
				const v = values.find((value) =>
					typed.toLowerCase().startsWith(value.toLowerCase()),
				);
				return v
					? { value: v, rest: typed.slice(v.length).trim() }
					: expected();
			}
			const match = firstAndRest(WORD, text);
			if (!match) return expected();
			const v = find(match[0]);
			return v ? { value: v, rest: match[1] } : expected(match[0]);
		},
	};
}

/**
 * A number, read from text as JavaScript reads `+word` ("1.5", "-3" and "1e2" are
 * numbers). `integer`: the slash option takes whole numbers only; the text form still
 * reads any number, so the command can say what's wrong with it.
 */
export function number(opts: {
	description: string;
	integer?: true;
}): Arg<number> {
	return {
		kind: "number",
		description: opts.description,
		inGuild: false,
		option: () => ({
			type: opts.integer
				? d.ApplicationCommandOptionType.Integer
				: d.ApplicationCommandOptionType.Number,
			description: opts.description,
			required: true,
		}),
		fromSlash: (value) =>
			typeof value?.value === "number" ? value.value : notFound("number"),
		fromText(text) {
			const match = firstAndRest(WORD, text);
			if (!match || Number.isNaN(+match[0])) return notFound("number");
			return { value: +match[0], rest: match[1] };
		},
	};
}

/**
 * A duration in milliseconds ("1h 30min"); suggests completions on slash unless
 * `autocomplete: false` (a slash option registered without them).
 */
export function duration(opts: {
	description: string;
	autocomplete?: false;
}): Arg<number> {
	const suggest = opts.autocomplete !== false;
	return {
		kind: "duration",
		description: opts.description,
		inGuild: false,
		option: () => ({
			type: d.ApplicationCommandOptionType.String,
			description: opts.description,
			required: true,
			autocomplete: suggest,
		}),
		fromSlash(value) {
			const r = durationFromSlash(slashString(value) ?? "");
			return "ms" in r
				? r.ms
				: new ArgError(r.error, { page: "/arg/duration/" + r.error });
		},
		fromText(text) {
			const r = durationFromText(text);
			if ("error" in r)
				return new ArgError(r.error, {
					page: "/arg/duration/" + r.error,
				});
			return { value: r.ms, rest: r.rest };
		},
		autocomplete: suggest
			? (typed) =>
					durationFromSlash(typed).suggestions.map((s) => ({
						name: s,
						value: s,
					}))
			: undefined,
	};
}
