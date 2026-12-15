import { log } from "../observability/log";

/**
 * Runs `cb` now and then `ms` after each run finishes, so two runs never overlap: for
 * messages edited as something changes, within Discord's edit rate limits. After `end()`
 * (also from inside `cb`) nothing runs again; a run that throws is logged and ends it too.
 */
export function setEditInterval(
	cb: () => Promise<void>,
	ms = 3000,
): { end: () => void } {
	let ended = false;
	let timer: NodeJS.Timeout | undefined;
	const run = async () => {
		try {
			await cb();
		} catch (e) {
			log.warn("edit message failed (this stops the edits)", { err: e });
			ended = true;
		}
		if (!ended) timer = setTimeout(() => void run(), ms);
	};
	timer = setTimeout(() => void run(), 0);
	return {
		end: () => {
			ended = true;
			clearTimeout(timer);
		},
	};
}
