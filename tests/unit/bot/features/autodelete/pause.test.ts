// src/bot/features/autodelete/pause.ts: when a rule pauses in a channel where the bot can't delete.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeleteRule } from "../../../../../src/bot/features/autodelete/storage";

import { createPauseTracker } from "../../../../../src/bot/features/autodelete/pause";
import { asChannelId } from "../../../helpers/ids";

const WINDOW_MS = 5 * 60 * 1000;
const rule: DeleteRule = {
	id: 1,
	type: "delete",
	channels: [asChannelId("100")],
	exactChannels: false,
	users: [],
	roles: [],
	messages: { type: "all" },
	afterMs: 1000,
	keepRoles: [],
	onlyRoles: [],
	disabled: false,
	pausedIn: [],
};

/** A stored pause that finishes when the test says so. */
function slowStore() {
	const writes: { paused: boolean; done: (changed: boolean) => void }[] = [];
	const savePaused = (paused: boolean) =>
		new Promise<boolean>((done) => writes.push({ paused, done }));
	return { savePaused, writes };
}

describe("canQueueDelete", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("a match while the pause is being stored is skipped too", async () => {
		vi.useFakeTimers();
		const { canQueueDelete } = createPauseTracker();
		const { savePaused, writes } = slowStore();
		const allowed = (canDelete: boolean) =>
			canQueueDelete("g1", rule, asChannelId("100"), canDelete, {
				timedEvents: { cancelDeletesInChannel: async () => 0 },
				savePaused,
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
