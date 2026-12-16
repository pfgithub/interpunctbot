// Durations like "1h 30min", for the `duration` argument.
//
// Two readings: text commands take a duration from the start of the rest of the message
// and leave what follows (e.g. `remindme 2 days do a thing`); slash options are the whole
// value and come with suggestions while typing.

import { nullProto } from "../../lib/safekeys";
import {
	DAY,
	HOUR,
	MINUTE,
	MONTH,
	SECOND,
	WEEK,
	YEAR,
} from "../../lib/time-units";
const UNITS: { [name: string]: number } = nullProto({
	ms: 1,
	millisecond: 1,
	milliseconds: 1,
	// common misspellings, accepted too
	milisecond: 1,
	miliseconds: 1,
	s: SECOND,
	sec: SECOND,
	secs: SECOND,
	second: SECOND,
	seconds: SECOND,
	m: MINUTE,
	min: MINUTE,
	mins: MINUTE,
	minute: MINUTE,
	minutes: MINUTE,
	h: HOUR,
	hr: HOUR,
	hrs: HOUR,
	hour: HOUR,
	hours: HOUR,
	d: DAY,
	day: DAY,
	days: DAY,
	w: WEEK,
	week: WEEK,
	weeks: WEEK,
	mo: MONTH,
	month: MONTH,
	months: MONTH,
	y: YEAR,
	yr: YEAR,
	year: YEAR,
	years: YEAR,
	// decimal time and other jokes
	ll: 864000,
	cc: 86400,
	ii: 864,
	qm: 108 / 125,
});

/**
 * The next number and unit at the start of `text`, after a comma between pairs. `at` is
 * `text` without that comma; `afterNumber` what follows the number.
 */
type Pair =
	| { kind: "no-number"; at: string }
	| { kind: "no-unit"; at: string; afterNumber: string }
	| { kind: "unknown-unit"; at: string; afterNumber: string; unit: string }
	| {
			kind: "pair";
			at: string;
			afterNumber: string;
			ms: number;
			/** what follows the unit */
			rest: string;
	  };

function nextPair(text: string): Pair {
	const at = text.startsWith(",") ? text.substring(1).trim() : text;
	const num = /^[0-9.-]+/.exec(at);
	if (!num || isNaN(+num[0])) return { kind: "no-number", at };
	const afterNumber = at.substring(num[0].length).trim();
	const unit = /^[A-Za-z]+/.exec(afterNumber);
	if (!unit) return { kind: "no-unit", at, afterNumber };
	const size = UNITS[unit[0].toLowerCase()];
	if (size === undefined)
		return {
			kind: "unknown-unit",
			at,
			afterNumber,
			unit: unit[0].toLowerCase(),
		};
	return {
		kind: "pair",
		at,
		afterNumber,
		ms: +num[0] * size,
		rest: afterNumber.substring(unit[0].length).trim(),
	};
}

/** What's wrong with a duration: each is an error page, /arg/duration/<error>, on both surfaces. */
export type DurationError = "not-found" | "bad-unit" | "in-the-past";

/** A duration at the start of `text`; `rest` is what follows it. */
export function durationFromText(
	text: string,
): { ms: number; rest: string } | { error: DurationError } {
	if (!text.trim()) return { error: "not-found" };
	let rest = text;
	let total = 0;
	let found = false;
	for (;;) {
		const p = nextPair(rest);
		if (p.kind !== "pair") {
			if (p.kind !== "no-number" && !found) return { error: "bad-unit" };
			// "2 days 3" or "2 days 3 things": the duration ends before "3"
			rest = p.at;
			break;
		}
		total += p.ms;
		rest = p.rest;
		found = true;
	}
	if (rest.startsWith(",")) rest = rest.substring(1).trim();
	if (!found) return { error: "not-found" };
	const ms = Math.round(total);
	if (ms < 0) return { error: "in-the-past" };
	return { ms, rest };
}

const EXAMPLES = ["10sec", "3min", "2hr"];

/** A slash option's whole value, with what to suggest while it's typed. */
export function durationFromSlash(
	value: string,
): { suggestions: string[] } & ({ ms: number } | { error: DurationError }) {
	const fail = (error: DurationError, suggestions = EXAMPLES) => ({
		error,
		suggestions,
	});
	if (!value.trim()) return fail("not-found");
	let rest = value.trim();
	let typed = ""; // the complete number+unit pairs so far
	let total = 0;
	while (rest.trim()) {
		const start = rest;
		const p = nextPair(rest);
		if (p.kind === "no-number")
			return fail("not-found", [
				typed,
				...EXAMPLES.map((e) => typed + " " + e),
			]);
		// everything typed up to this number: "1h 2" → "1h 2" + sec, min, hr
		const withNumber =
			typed + start.substring(0, start.length - p.afterNumber.length);
		const unitSuggestions = [
			typed,
			...["sec", "min", "hr"].map((u) => withNumber + u),
		];
		if (p.kind === "no-unit" || p.kind === "unknown-unit")
			return fail("bad-unit", unitSuggestions);
		rest = p.rest;
		total += p.ms;
		typed += start.substring(0, start.length - rest.length);
	}
	const ms = Math.round(total);
	if (ms < 0) return fail("in-the-past");
	return {
		ms,
		suggestions: [typed, ...EXAMPLES.map((e) => typed + " " + e)],
	};
}

/** A time typed whole, as a clock (9:41, 1:02:03) or a duration (9m 41s); undefined for anything else. */
export function typedTime(text: string): number | undefined {
	const clock = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(
		text.trim(),
	);
	if (clock)
		return (
			Number(clock[1] ?? 0) * HOUR +
			Number(clock[2]) * MINUTE +
			Number(clock[3]) * SECOND
		);
	const r = durationFromText(text);
	return "error" in r || r.rest ? undefined : r.ms;
}
