/**
 * Waits `ms`. With `unref`, the timer doesn't keep the process alive (for waits in background
 * jobs that shouldn't delay an exit).
 */
export function sleep(
	ms: number,
	opts: { unref?: boolean } = {},
): Promise<void> {
	return new Promise((resolve) => {
		const timer = setTimeout(resolve, ms);
		if (opts.unref) timer.unref();
	});
}
