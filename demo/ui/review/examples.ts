// Which of a string's recorded examples a context is, as strings/flags.txt knows it: shared by
// the review's server (demo/review.ts) and page.

import type { Context, ExampleAt } from "../../review-api.ts";

/**
 * Where context `context` is among `contexts` (a string's, sorted as ReviewString gives them):
 * its test, and which of the string's examples from that test it is.
 */
export function exampleAt(
	all: readonly Context[],
	contexts: readonly number[],
	context: number,
): ExampleAt {
	const test = all[context]!.label;
	return {
		test,
		n: contexts.filter((i) => i < context && all[i]!.label === test).length,
	};
}
