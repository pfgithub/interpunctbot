// Promises the bot doesn't wait for, or waits for only to learn whether they failed.

import { reportError } from "./report-error";

/** A rejection as an Error: an object is taken as one (typed, not checked); anything else is wrapped. */
function asError(thrown: unknown): Error {
	return thrown != null && typeof thrown === "object"
		? (thrown as Error)
		: new Error("primitive error: " + String(thrown));
}

/** Awaits `v` and returns its result, or its error, instead of throwing. */
export async function settle<T>(
	v: Promise<T>,
): Promise<
	{ error: Error; result: undefined } | { error: undefined; result: T }
> {
	try {
		return { result: await v, error: undefined };
	} catch (e) {
		return { error: asError(e), result: undefined };
	}
}

/**
 * Reports an error from work nobody waited for; `what` is a code-defined description of
 * the work, like "activity update".
 */
export function reportBackgroundFailure(thrown: unknown, what: string): void {
	reportError(undefined, "background", asError(thrown), { route: what });
}

/** Runs `v` without waiting for it; if it fails, the error is reported. */
export function runInBackground(v: Promise<unknown>, what: string): void {
	v.catch((e: unknown) => reportBackgroundFailure(e, what));
}
