// UTC days, for rows counted per day: a day as a number (days since 1970-01-01) and as the
// "YYYY-MM-DD" text stored in the database.

import { DAY } from "./time-units";

/** The UTC day `ms` (ms since 1970) falls on, as days since 1970-01-01. */
export function utcDay(ms: number): number {
	return Math.floor(ms / DAY);
}

/** A UTC day (days since 1970-01-01) as "YYYY-MM-DD". */
export function utcDate(day: number): string {
	return new Date(day * DAY).toISOString().slice(0, 10);
}
