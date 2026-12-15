// When the bot became ready, for the uptime in `ip!stats`.

let readyAt = 0;

/** Records that the bot is ready now (its gateway's READY). */
export function markReady(now = Date.now()): void {
	readyAt = now;
}

/** When the bot was last ready (0 before it was). */
export function readySince(): number {
	return readyAt;
}
