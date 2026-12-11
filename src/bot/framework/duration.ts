// Durations like "1h 30min", for the `duration` argument.
//
// Two readings, both kept from today: text commands take a duration from the start of the
// rest of the message and leave what follows (argumentparser.ts DurationArgumentType, e.g.
// `remindme 2 days do a thing`); slash options are the whole value and come with
// suggestions while typing (libfancy's SlashCommandArgDuration).

import { nullProto } from "../../safekeys";

const SEC = 1000,
	MIN = 60 * SEC,
	HR = 60 * MIN,
	DAY = 24 * HR;
const UNITS: { [name: string]: number } = nullProto({
	ms: 1,
	milisecond: 1,
	miliseconds: 1,
	s: SEC,
	sec: SEC,
	secs: SEC,
	second: SEC,
	seconds: SEC,
	m: MIN,
	min: MIN,
	mins: MIN,
	minute: MIN,
	minutes: MIN,
	h: HR,
	hr: HR,
	hrs: HR,
	hour: HR,
	hours: HR,
	d: DAY,
	day: DAY,
	days: DAY,
	w: 7 * DAY,
	week: 7 * DAY,
	weeks: 7 * DAY,
	mo: 2629746000,
	month: 2629746000,
	months: 2629746000,
	y: 31556952000,
	yr: 31556952000,
	year: 31556952000,
	years: 31556952000,
	// decimal time and other jokes
	ll: 864000,
	cc: 86400,
	ii: 864,
	qm: 108 / 125,
});

type TextDurationError = "not-found" | "bad-unit" | "in-the-past";

/** A duration at the start of `text`; `rest` is what follows it. */
export function durationFromText(
	text: string,
): { ms: number; rest: string } | { error: TextDurationError } {
	if (!text.trim()) return { error: "not-found" };
	let rest = text;
	let total = 0;
	let found = false;
	for (;;) {
		if (rest.startsWith(",")) rest = rest.substring(1).trim();
		const num = /^[0-9.-]+/.exec(rest);
		if (!num || isNaN(+num[0])) break;
		const afterNum = rest.substring(num[0].length).trim();
		const unit = /^[A-Za-z]+/.exec(afterNum);
		if (!unit) {
			if (!found) return { error: "bad-unit" };
			break; // "2 days 3": the duration ends before "3"
		}
		const size = UNITS[unit[0].toLowerCase()];
		if (size === undefined) {
			if (!found) return { error: "bad-unit" };
			// a known bug, pinned in tests/unit/framework/args.test.ts: "2 days 3 things"
			// leaves "things" (the 3 is dropped)
			rest = afterNum;
			break;
		}
		rest = afterNum.substring(unit[0].length).trim();
		total += +num[0] * size;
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
export function durationFromSlash(value: string): {
	ms: number | undefined;
	suggestions: string[];
	error: string | undefined;
} {
	const fail = (error: string, suggestions = EXAMPLES) => ({
		ms: undefined,
		suggestions,
		error,
	});
	if (!value.trim()) return fail("missing duration");
	let rest = value.trim();
	let typed = ""; // the complete number+unit pairs so far
	let total = 0;
	while (rest.trim()) {
		const start = rest;
		if (rest.startsWith(",")) rest = rest.substring(1).trim();
		const num = /^[0-9.-]+/.exec(rest);
		if (!num || isNaN(+num[0]))
			return fail("missing number", [
				typed,
				...EXAMPLES.map((e) => typed + " " + e),
			]);
		const afterNum = rest.substring(num[0].length).trim();
		const withNumber = start.substring(0, start.length - afterNum.length);
		const unitSuggestions = [
			typed,
			...["sec", "min", "hr"].map((u) => withNumber + u),
		];
		const unit = /^[A-Za-z]+/.exec(afterNum);
		if (!unit) return fail("missing unit", unitSuggestions);
		const size = UNITS[unit[0].toLowerCase()];
		if (size === undefined)
			return fail(
				"unsupported unit: " + unit[0].toLowerCase(),
				unitSuggestions,
			);
		rest = afterNum.substring(unit[0].length).trim();
		total += +num[0] * size;
		typed += start.substring(0, start.length - rest.length);
	}
	const ms = Math.round(total);
	if (ms < 0) return fail("the time cannot be in the past.");
	return {
		ms,
		suggestions: [typed, ...EXAMPLES.map((e) => typed + " " + e)],
		error: undefined,
	};
}
