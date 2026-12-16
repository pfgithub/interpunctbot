// The edge's metrics as Prometheus renders them.

import { render } from "../../../src/edge/edge-metrics";

/** The value of one of the edge's `series` (with its labels), 0 if it has none yet. */
export function metricValue(series: string): number {
	const line = render()
		.split("\n")
		.find((l) => l.startsWith(series + " "));
	return line ? Number(line.slice(series.length + 1)) : 0;
}
