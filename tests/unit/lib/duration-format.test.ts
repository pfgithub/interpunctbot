// src/lib/duration-format.ts: how the bot prints durations (autodelete and slowmode
// times, speedrun.com run times, the uptime in ip!stats).

import { describe, expect, it } from "vitest";
import {
	durationFormat,
	speedrunTimeFormat,
	uptimeFormat,
} from "../../../src/lib/duration-format";

const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;
// the duration argument's units (src/bot/framework/duration.ts)
const MONTH = 2629746000;
const YEAR = 31556952000;

describe("durationFormat: the largest three non-zero units", () => {
	it.each([
		[0, "0ms"],
		[1, "1ms"],
		[999, "999ms"],
		[1000, "1 second"],
		[1001, "1 second, 001ms"],
		[1500, "1 second, 500ms"],
		[59_999, "59 seconds, 999ms"],
		[M, "1 minute"],
		[M + S, "1 minute, 1 second"],
		[H - 1, "59 minutes, 59 seconds, 999ms"],
		[H, "1 hour"],
		[H + M + S + 1, "1 hour, 1 minute, 1 second"],
		[6 * H, "6 hours"],
		[D - 1, "23 hours, 59 minutes, 59 seconds"],
		[D, "1 day"],
		[D + H + M + S + 1, "1 day, 1 hour, 1 minute"],
		[7 * D, "1 week"],
		[14 * D + 3 * H, "2 weeks, 3 hours"],
		// a month here is 30 days once at least 30.44 days have passed
		[30 * D, "4 weeks, 2 days"],
		[31 * D, "1 month, 1 day"],
		[45 * D + 5 * M, "1 month, 2 weeks, 1 day"],
		[365 * D, "11 months, 4 weeks, 2 days"],
		[400 * D + H + M + S + 1, "1 year, 1 month, 4 days"],
		// fractions of a millisecond are rounded
		[0.4, "0ms"],
		[0.864, "1ms"],
		[1234.5678, "1 second, 235ms"],
	])("%s ms → %s", (ms, text) => {
		expect(durationFormat(ms)).toBe(text);
	});

	it("Infinity is forever", () => {
		expect(durationFormat(Infinity)).toBe("forever");
		expect(durationFormat(-Infinity)).toBe("-forever");
		expect(uptimeFormat(Infinity)).toBe("forever");
	});

	it("thousands separators, sign and NaN", () => {
		expect(durationFormat(1000 * YEAR)).toBe("1,000 years");
		expect(durationFormat(1e6 * YEAR)).toBe("1,000,000 years");
		expect(durationFormat(-(D + H + M + S + 1))).toBe(
			"-1 day, 1 hour, 1 minute",
		);
		expect(durationFormat(-0.4)).toBe("0ms");
		expect(durationFormat(NaN)).toBe("0ms");
		expect(uptimeFormat(1000 * YEAR)).toBe(
			"1,000 years 0 months 0 weeks 0 days, 0h:00m:0.000s",
		);
		expect(uptimeFormat(-M)).toBe("-1m:0.000s");
		expect(speedrunTimeFormat(-1)).toBe("-1.000s");
	});

	it("a month or a year from the duration argument prints as one", () => {
		// the argument's month is 30.436875 days
		expect(durationFormat(MONTH)).toBe("1 month");
		expect(durationFormat(YEAR)).toBe("1 year");
		expect(durationFormat(3 * MONTH + 2 * H)).toBe("3 months, 2 hours");
		// in days, it stays in days
		expect(durationFormat(31 * D)).toBe("1 month, 1 day");
	});

	it("just under 335 days: no negative units", () => {
		expect(durationFormat(335 * D - H)).toBe(
			"11 months, 3 hours, 39 minutes",
		);
	});
});

describe("speedrunTimeFormat: a run time in seconds", () => {
	it.each([
		[0, "0s"],
		[12.3456, "12.346s"],
		[59.999, "59.999s"],
		[65.5, "1m:05.500s"],
		[1625.5, "27m:05.500s"],
		[1625.53, "27m:05.530s"],
		[3723.25, "1h:02m:03.250s"],
		[86400, "1 day, 0h:00m:00.000s"],
		[90061.1, "1 day, 1h:01m:01.100s"],
		[1e7, "3 months 3 weeks 3 days, 17h:46m:40.000s"],
	])("%s s → %s", (seconds, text) => {
		expect(speedrunTimeFormat(seconds)).toBe(text);
	});

	it("under a second, the time still shows the seconds", () => {
		expect(speedrunTimeFormat(0.5)).toBe("0.500s");
		expect(speedrunTimeFormat(0.001)).toBe("0.001s");
	});
});

describe("uptimeFormat: the uptime in ms (seconds unpadded)", () => {
	it.each([
		[999, "0.999s"],
		[1000, "1.000s"],
		[M, "1m:0.000s"],
		[M + S, "1m:1.000s"],
		[H, "1h:00m:0.000s"],
		[H + M + S + 1, "1h:01m:1.001s"],
		[D, "1 day, 0h:00m:0.000s"],
		[7 * D, "1 week 0 days, 0h:00m:0.000s"],
		[14 * D + 3 * H, "2 weeks 0 days, 3h:00m:0.000s"],
		[31 * D, "1 month 0 weeks 1 day, 0h:00m:0.000s"],
		[45 * D + 5 * M, "1 month 2 weeks 1 day, 0h:05m:0.000s"],
		[365 * D, "11 months 4 weeks 2 days, 0h:00m:0.000s"],
		[YEAR, "1 year 0 months 0 weeks 0 days, 0h:00m:0.000s"],
		[
			400 * D + H + M + S + 1,
			"1 year 1 month 0 weeks 4 days, 1h:01m:1.001s",
		],
	])("%s ms → %s", (ms, text) => {
		expect(uptimeFormat(ms)).toBe(text);
	});
});
