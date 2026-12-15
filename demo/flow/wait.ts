// Waiting for the bot in a fake Discord: until it has answered what happened and gone
// quiet, the way a flow step (runner.ts) and the tests decide a step is done.

import type { FakeDiscord } from "../../tests/harness/fake-discord.ts";
import { sleep } from "../../src/lib/sleep.ts";

/** How long a wait gives up after, unless the options say otherwise. */
export const MAX_WAIT_MS = 15_000;

export type WaitOptions = {
	/** how long the bot must be quiet (no REST calls, none in flight) to count as done */
	quietMs?: number;
	/** how long to wait for a first call before deciding the bot won't answer */
	firstMs?: number;
	/** give up after this long */
	maxMs?: number;
};

/**
 * Wait until the bot has answered what happened after `after` (a mark()) and gone quiet.
 * The defaults grow with the fake's latency.
 */
export async function waitForBot(
	discord: FakeDiscord,
	after: number,
	opts: WaitOptions = {},
): Promise<{ timedOut: boolean }> {
	const lat = discord.latency.restMs + discord.latency.gatewayMs;
	const quietMs = opts.quietMs ?? 250 + 2 * lat;
	const firstMs = opts.firstMs ?? 1000 + 2 * lat;
	const maxMs = opts.maxMs ?? MAX_WAIT_MS;
	const start = Date.now();
	let last = start;
	let count = discord.calls.length;
	let answered = false;
	for (;;) {
		await sleep(20);
		const now = Date.now();
		if (discord.calls.length !== count || discord.inflight > 0) {
			count = discord.calls.length;
			last = now;
			answered = true;
		}
		answered ||= discord.calls.length > after;
		if (answered ? now - last >= quietMs : now - start >= firstMs)
			return { timedOut: false };
		if (now - start >= maxMs) return { timedOut: true };
	}
}
