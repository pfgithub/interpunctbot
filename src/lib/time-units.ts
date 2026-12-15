// Lengths of time in milliseconds, for reading and writing durations.

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;
/** The average month of the Gregorian calendar: 146097 days in 4800 months. */
export const MONTH = (146097 * DAY) / 4800;
export const YEAR = 12 * MONTH;
