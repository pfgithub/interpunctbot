// The part of @bcoe/v8-coverage (untyped) that coverage-report.mts uses.
declare module "@bcoe/v8-coverage" {
	import type { Profiler } from "node:inspector";
	export type ProcessCov = { result: Profiler.ScriptCoverage[] };
	/** Merges the coverage of several processes, adding up the counts per script. */
	export function mergeProcessCovs(processCovs: ProcessCov[]): ProcessCov;
}
