// Promises the bot doesn't wait for, or waits for only to learn whether they failed.

import { asError } from "../lib/as-error";
import { reportError } from "./report-error";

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

/** The work runInBackground starts while backgroundStartedBy runs its function. */
let started: Promise<unknown>[] | undefined;

/** Runs `v` without waiting for it; if it fails, the error is reported. */
export function runInBackground(v: Promise<unknown>, what: string): void {
	const settled = v.catch((e: unknown) => reportBackgroundFailure(e, what));
	started?.push(settled);
}

/**
 * Counts `v` as work the gateway event being handled started (backgroundStartedBy), as
 * runInBackground does, leaving what handles its result to the caller.
 */
export function startedWork(v: Promise<unknown>): void {
	started?.push(v.then(noop, noop));
}

const noop = () => undefined;

/**
 * Runs `f` and returns the work it started with runInBackground, each settling when that
 * work has (for the tests' gatewayEventHandled event: a gateway event's handlers start
 * their work this way).
 */
export function backgroundStartedBy(f: () => void): Promise<unknown>[] {
	const outer = started;
	const mine: Promise<unknown>[] = [];
	started = mine;
	try {
		f();
	} finally {
		started = outer;
	}
	return mine;
}
