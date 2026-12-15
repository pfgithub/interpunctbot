import { plural } from "./text";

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

/** The average month of the Gregorian calendar (146097 days in 4800 months), as the duration argument reads "1 month". */
const MONTH = (146097 * DAY) / 4800;

/**
 * Splits a duration (rounded to the millisecond) into whole average months (12 to a year)
 * and the rest. The months can take away exactly that many average months, or the nearest
 * whole number of days (30 for one month, 335 for eleven): whichever leaves fewer non-zero
 * units, days when it's a tie, never a negative rest. So a duration typed in months prints
 * in months ("1 month", not "1 month, 10 hours, 29 minutes") and one typed in days in days
 * ("31 days" is "1 month, 1 day").
 */
function split(time: number): Parts {
	const ms = Math.round(time);
	const totalMonths = Math.floor(ms / MONTH);
	const exact = splitRest(totalMonths, ms - totalMonths * MONTH);
	const daysRest = ms - Math.round((totalMonths * MONTH) / DAY) * DAY;
	if (daysRest < 0) return exact;
	const days = splitRest(totalMonths, daysRest);
	return nonZero(exact) < nonZero(days) ? exact : days;
}

function splitRest(totalMonths: number, rest: number): Parts {
	const years = Math.floor(totalMonths / 12);
	const take = (unit: number) => {
		const n = Math.floor(rest / unit);
		rest -= n * unit;
		return n;
	};
	return {
		years,
		months: totalMonths - years * 12,
		weeks: take(WEEK),
		days: take(DAY),
		hours: take(HOUR),
		minutes: take(MINUTE),
		seconds: take(SECOND),
		milliseconds: rest,
	};
}

/** how many units are not zero */
const nonZero = (p: Parts) => Object.values(p).filter((n) => n !== 0).length;

// thousands separators ("1,000 years")
const num = (n: number) => n.toLocaleString("en-US");
const pad = (n: number, length: number) => num(n).padStart(length, "0");

/**
 * Formats the duration's size, with "-" in front of a negative one (unless it rounds to 0 ms);
 * NaN counts as 0, and an infinite one is "forever" (it has no units to split into).
 */
function signed(time: number, format: (p: Parts) => string): string {
	if (Number.isNaN(time)) time = 0;
	if (!Number.isFinite(time)) return time < 0 ? "-forever" : "forever";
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
 * "1 week 2 days, 3h:04m:05.006s", leaving out the leading units that are zero (down to
 * the seconds).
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
	const seconds = units.length - 2;
	// milliseconds alone still show the seconds ("0.500s"); nothing at all is "0s"
	let first = units.findIndex(([n]) => n !== 0);
	if (first === -1) first = units.length - 1;
	else if (first > seconds) first = seconds;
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
