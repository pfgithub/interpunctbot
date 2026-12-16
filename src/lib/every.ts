// A job that runs on a schedule for as long as the process does.

/**
 * Calls `fn` every `intervalMs`, and once `firstAfterMs` from now if that is given (0: right
 * away, before this returns). The timers don't keep the process alive. The result stops them.
 */
export function every(
	intervalMs: number,
	fn: () => void,
	firstAfterMs?: number,
): () => void {
	let first: NodeJS.Timeout | undefined;
	if (firstAfterMs === 0) fn();
	else if (firstAfterMs !== undefined)
		first = setTimeout(fn, firstAfterMs).unref();
	const repeat = setInterval(fn, intervalMs).unref();
	return () => {
		clearTimeout(first);
		clearInterval(repeat);
	};
}
