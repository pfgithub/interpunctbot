import moment from "moment";
import mdf from "moment-duration-format";

mdf(moment as any);

export function durationFormat(time: number): string {
	const duration = moment.duration(time, "ms");
	// return duration.humanize();
	return duration
		.format(
			"y [years,] M [months,] w [weeks,] d [days,] h [hours,] m [minutes,] s [seconds,] SSS[ms]",
		)
		.split(", ")
		.map((l) =>
			+l.trim().split(" ")[0] === 0
				? undefined
				: l === "000ms"
					? undefined
					: l,
		)
		.filter((q) => q)
		.filter((q, i) => i <= 2)
		.join(", ");
}

/** A speedrun.com run time (seconds), e.g. "1h:02m:03.250s". */
export function speedrunTimeFormat(seconds: number): string {
	return moment
		.duration(seconds, "seconds")
		.format(
			"y [years] M [months] w [weeks] d [days,] h[h]:mm[m]:ss.SSS[s]",
		);
}

/** The bot's uptime (ms), e.g. "2 days, 3h:04m:5.000s". */
export function uptimeFormat(time: number): string {
	return moment
		.duration(time)
		.format("y [years] M [months] w [weeks] d [days,] h[h]:mm[m]:s.SSS[s]");
}
