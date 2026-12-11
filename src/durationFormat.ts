const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

type Parts = {
	years: number;
	months: number;
	weeks: number;
	days: number;
	hours: number;
	minutes: number;
	seconds: number;
	milliseconds: number;
};

/**
 * Splits a duration (rounded to the millisecond) into units. Whole months are
 * counted with the average month (146097 days per 4800 months), but take away a
 * whole number of days (30 for one month, 335 for eleven); the rest is split
 * exactly. Just under a whole number of months, that rounding leaves a negative
 * remainder ("-1 weeks"; pinned as a known bug in the tests).
 */
function split(time: number): Parts {
	const ms = Math.round(time);
	const totalMonths = Math.floor(((ms / DAY) * 4800) / 146097);
	const years = Math.floor(totalMonths / 12);
	const months = totalMonths - years * 12;
	// halves round toward fewer days
	const monthDays = -Math.round((-totalMonths * 146097) / 4800);
	let rest = ms - monthDays * DAY;
	const take = (unit: number) => {
		const n = Math.floor(rest / unit);
		rest -= n * unit;
		return n;
	};
	return {
		years,
		months,
		weeks: take(WEEK),
		days: take(DAY),
		hours: take(HOUR),
		minutes: take(MINUTE),
		seconds: take(SECOND),
		milliseconds: rest,
	};
}

const plural = (n: number, unit: string) => (n === 1 ? unit : unit + "s");
// thousands separators ("1,000 years"); Infinity prints as "∞"
const num = (n: number) => n.toLocaleString("en-US");
const pad = (n: number, length: number) => num(n).padStart(length, "0");

/** Formats the duration's size, with "-" in front of a negative one (unless it rounds to 0 ms); NaN counts as 0. */
function signed(time: number, format: (p: Parts) => string): string {
	if (Number.isNaN(time)) time = 0;
	const size = Math.abs(time);
	const text = format(split(size));
	return time < 0 && Math.round(size) !== 0 ? "-" + text : text;
}

/** e.g. "1 hour, 1 minute, 1 second": the largest three non-zero units. */
export function durationFormat(time: number): string {
	return signed(time, largestUnits);
}

function largestUnits(p: Parts): string {
	const units: [number, string][] = [
		[p.years, "year"],
		[p.months, "month"],
		[p.weeks, "week"],
		[p.days, "day"],
		[p.hours, "hour"],
		[p.minutes, "minute"],
		[p.seconds, "second"],
	];
	const parts = units
		.filter(([n]) => n !== 0)
		.map(([n, unit]) => `${num(n)} ${plural(n, unit)}`);
	if (parts.length === 0) return `${num(p.milliseconds)}ms`;
	if (p.milliseconds) parts.push(pad(p.milliseconds, 3) + "ms");
	return parts.slice(0, 3).join(", ");
}

/**
 * "1 week 2 days, 3h:04m:05.006s", leaving out the leading units that are zero.
 * The first unit shown is not zero-padded.
 */
function clockFormat(p: Parts, secondsLength: number): string {
	const units: [number, number, string][] = [
		[p.years, 1, plural(p.years, " year") + " "],
		[p.months, 1, plural(p.months, " month") + " "],
		[p.weeks, 1, plural(p.weeks, " week") + " "],
		[p.days, 1, plural(p.days, " day") + ", "],
		[p.hours, 1, "h:"],
		[p.minutes, 2, "m:"],
		[p.seconds, secondsLength, "."],
		[p.milliseconds, 3, "s"],
	];
	let first = units.findIndex(([n]) => n !== 0);
	if (first === -1) first = units.length - 1;
	return units
		.slice(first)
		.map(
			([n, length, text], i) =>
				(i === 0 ? num(n) : pad(n, length)) + text,
		)
		.join("");
}

/** A speedrun.com run time (seconds), e.g. "1h:02m:03.250s". */
export function speedrunTimeFormat(seconds: number): string {
	return signed(seconds * 1000, (p) => clockFormat(p, 2));
}

/** The bot's uptime (ms), e.g. "2 days, 3h:04m:5.000s". */
export function uptimeFormat(time: number): string {
	return signed(time, (p) => clockFormat(p, 1));
}
