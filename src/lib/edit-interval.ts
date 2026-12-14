import { log } from "../observability/log";

/**
 * Runs `cb` now and then every `ms` after it finishes (with `manual`, only when `trigger`
 * is called), never two at once: a trigger while it runs queues one more run. After
 * `end` (also from inside `cb`) nothing runs again. Used for
 * messages that are edited as something changes, within Discord's edit rate limits.
 */
export function setEditInterval(
	cb: () => Promise<void>,
	ms = 3000,
	manual = false,
): { end: () => void; trigger: () => void } {
	let running = false;
	let shouldQueue = false;
	let ended = false;
	const makeTimeout = () => () => (
		(async () => {
			nextTimeout = undefined;
			running = true;
			await cb();
			running = false;
			if (ended) return;
			if (shouldQueue || (!nextTimeout && !manual)) {
				shouldQueue = false;
				nextTimeout = setTimeout(makeTimeout(), ms);
			}
		})().catch((e: unknown) => {
			log.warn(
				"edit message failed (this stops message editing, even manually triggered)",
				{ err: e },
			);
			nextTimeout = undefined;
		}),
		undefined
	);
	let nextTimeout: NodeJS.Timeout | undefined = setTimeout(makeTimeout(), 0);
	return {
		end: () => {
			ended = true;
			if (nextTimeout) clearTimeout(nextTimeout);
			nextTimeout = undefined;
		},
		trigger: () => {
			if (ended) return;
			if (running) shouldQueue = true;
			else nextTimeout = setTimeout(makeTimeout(), 0);
		},
	};
}
