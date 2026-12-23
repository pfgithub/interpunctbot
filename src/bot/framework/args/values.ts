// Arguments that are plain values typed as words: a word, a name, the rest of the message,
// one of a few words, a number, a duration.

import {
	fixedText,
	localize,
	type Catalog,
	type LocalizedPlain,
} from "../i18n";
import * as d from "discord-api-types/v10";
import {
	durationFromSlash,
	durationFromText,
	type DurationError,
} from "../duration";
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
	type ArgDescription,
	type Autocomplete,
	type Choice,
} from "./core";
import { plainField } from "../wire-text";
import type { Ctx } from "../context";

/** One word (the whole option value on slash). */
export function word(opts: {
	description?: ArgDescription;
	/** suggestions while the slash option is typed (e.g. a rule id from the database) */
	autocomplete?: Autocomplete;
}): Arg<string> {
	return {
		kind: "word",
		description: opts.description,
		inGuild: false,
		option: () => ({
			...stringOption(),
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
 * The rest of the message: must be the last argument. `maxLength` holds the slash option
 * to that many characters; the text form takes any, so the command checks it.
 */
export function words(opts: {
	description?: ArgDescription;
	/** suggestions while the slash option is typed */
	autocomplete?: Autocomplete;
	maxLength?: number;
}): Arg<string> {
	return {
		kind: "words",
		takesRest: true,
		description: opts.description,
		inGuild: false,
		option: () => ({
			...stringOption(),
			autocomplete: opts.autocomplete !== undefined,
			...(opts.maxLength !== undefined && {
				max_length: opts.maxLength,
			}),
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
	description?: ArgDescription;
	values: { readonly [value in T]: LocalizedPlain };
	noSpace?: true;
}): Arg<T> {
	const values = keysOf(opts.values);
	const find = (typed: string) =>
		values.find((v) => v.toLowerCase() === typed.toLowerCase());
	// what was typed, with the values: nothing typed, or no word of its own (noSpace), has
	// the page alone
	const expected = (got?: string) =>
		new ArgError({
			page: "/arg/enum/not-found",
			...(got !== undefined && {
				details: (t: Catalog) =>
					t.framework.args.expectedOneOfGot(
						values.map(escapeNoPings).join(" | "),
						escapeNoPings(got),
					),
			}),
		});
	return {
		kind: "enum",
		description: opts.description,
		inGuild: false,
		option: (t) => ({
			...stringOption(),
			choices: values.map((value) => ({
				...plainField("name", localize(opts.values[value], t)),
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
 * numbers). `integer`, `min` and `max` hold the slash option to whole numbers and the
 * range (Discord refuses others as they're typed); the text form still reads any number,
 * so the command checks them and can say what's wrong.
 */
export function number(opts: {
	description?: ArgDescription;
	integer?: true;
	min?: number;
	max?: number;
}): Arg<number> {
	return {
		kind: "number",
		description: opts.description,
		inGuild: false,
		option: () => ({
			type: opts.integer
				? d.ApplicationCommandOptionType.Integer
				: d.ApplicationCommandOptionType.Number,
			required: true,
			...(opts.min !== undefined && { min_value: opts.min }),
			...(opts.max !== undefined && { max_value: opts.max }),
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

/** A duration that doesn't parse: its error page explains it. */
const durationError = (error: DurationError) =>
	new ArgError({ page: "/arg/duration/" + error });

/**
 * A duration in milliseconds ("1h 30min"); suggests completions on slash unless
 * `autocomplete: false` (a slash option registered without them). `presets`: what it
 * suggests before anything is typed (common values, the current one).
 */
export function duration(opts: {
	description?: ArgDescription;
	autocomplete?: false;
	presets?: (ctx: Ctx) => Choice[] | Promise<Choice[]>;
}): Arg<number> {
	const suggest = opts.autocomplete !== false;
	return {
		kind: "duration",
		description: opts.description,
		inGuild: false,
		option: () => ({
			type: d.ApplicationCommandOptionType.String,
			required: true,
			autocomplete: suggest,
		}),
		fromSlash(value) {
			const r = durationFromSlash(slashString(value) ?? "");
			return "ms" in r ? r.ms : durationError(r.error);
		},
		fromText(text) {
			const r = durationFromText(text);
			if ("error" in r) return durationError(r.error);
			return { value: r.ms, rest: r.rest };
		},
		autocomplete: suggest
			? (typed, ctx) =>
					opts.presets && !typed.trim()
						? opts.presets(ctx)
						: durationFromSlash(typed).suggestions.map((s) => ({
								// a duration as typed, completed: "5" → "5m"
								name: fixedText(s),
								value: s,
							}))
			: undefined,
	};
}

/**
 * A yes-or-no switch, off unless given: a true/false option on slash, and `keyword` (in any
 * case) where it stands in text. Text without the keyword there leaves it off, and all of
 * the text is the next argument's.
 */
export function flag(opts: {
	description?: ArgDescription;
	keyword: string;
}): Arg<boolean> {
	return {
		kind: "flag",
		keyword: opts.keyword,
		description: opts.description,
		optional: true,
		inGuild: false,
		option: () => ({
			type: d.ApplicationCommandOptionType.Boolean,
			required: false,
		}),
		fromSlash: (value) => value?.value === true,
		fromText(text) {
			const match = firstAndRest(WORD, text);
			return match &&
				match[0].toLowerCase() === opts.keyword.toLowerCase()
				? { value: true, rest: match[1] }
				: { value: false, rest: text };
		},
	};
}
