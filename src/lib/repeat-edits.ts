import { logger } from "../observability/log";

const log = logger("repeated edits");

/**
 * Runs `edit` now and then `intervalMs` after each run finishes, so two runs never overlap:
 * for messages edited as something changes, within Discord's edit rate limits. After `end()`
 * (also from inside `edit`) nothing runs again; a run that throws is logged and ends it too.
 */
export function repeatEdits(
	edit: () => Promise<void>,
	intervalMs = 3000,
): { end: () => void } {
	let ended = false;
	let timer: NodeJS.Timeout | undefined;
	const run = async () => {
		try {
			await edit();
		} catch (e) {
			log.warn("edit failed, stopping the edits", { err: e });
			ended = true;
		}
		if (!ended) timer = setTimeout(() => void run(), intervalMs);
	};
	timer = setTimeout(() => void run(), 0);
	return {
		end: () => {
			ended = true;
			clearTimeout(timer);
		},
	};
}
