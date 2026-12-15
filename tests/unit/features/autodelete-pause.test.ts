// src/bot/features/autodelete/pause.ts: when a rule pauses in a channel where the bot can't delete.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { AutodeleteRule } from "../../../src/bot/features/autodelete/storage";

import { createPauseTracker } from "../../../src/bot/features/autodelete/pause";

const WINDOW_MS = 5 * 60 * 1000;
const rule: AutodeleteRule = {
	id: 1,
	type: "channel",
	channel: "100",
	duration: 1000,
};

/** A stored pause that finishes when the test says so. */
function slowStore() {
	const writes: { paused: boolean; done: (changed: boolean) => void }[] = [];
	const setPaused = (paused: boolean) =>
		new Promise<boolean>((done) => writes.push({ paused, done }));
	return { setPaused, writes };
}

describe("autodeleteAllowed", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("a match while the pause is being stored is skipped too", async () => {
		vi.useFakeTimers();
		const { autodeleteAllowed } = createPauseTracker();
		const { setPaused, writes } = slowStore();
		const allowed = (canDelete: boolean) =>
			autodeleteAllowed("g1", rule, "100", canDelete, {
				timedEvents: { cancelDeletesInChannel: async () => 0 },
				setPaused,
			});
		for (let i = 0; i < 4; i++) expect(await allowed(false)).toBe(true);
		vi.advanceTimersByTime(WINDOW_MS);
		const pausing = allowed(false);
		await vi.waitFor(() => expect(writes).toHaveLength(1));
		// the rule read for this message doesn't say paused yet: the write hasn't landed
		expect(await allowed(false)).toBe(false);
		writes[0]!.done(true);
		expect(await pausing).toBe(false);
		// nor after it landed, for a message matched against the rule read before
		expect(await allowed(false)).toBe(false);
		expect(writes).toHaveLength(1);
		// the permission is back: allowed, and counting starts over
		expect(await allowed(true)).toBe(true);
		expect(await allowed(false)).toBe(true);
	});
});
