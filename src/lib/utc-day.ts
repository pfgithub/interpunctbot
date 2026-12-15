// UTC days, for rows counted per day: a day as a number (days since 1970-01-01) and as the
// "YYYY-MM-DD" text stored in the database.

export const DAY_MS = 86_400_000;

/** The UTC day `ms` (ms since 1970) falls on, as days since 1970-01-01. */
export function utcDay(ms: number): number {
	return Math.floor(ms / DAY_MS);
}

/** A UTC day (days since 1970-01-01) as "YYYY-MM-DD". */
export function utcDate(day: number): string {
	return new Date(day * DAY_MS).toISOString().slice(0, 10);
}
