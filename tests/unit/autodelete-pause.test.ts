// src/autodeletePause.ts: when a rule pauses in a channel where the bot can't delete.

import { afterEach, describe, expect, it, vi } from "vitest";
import type Database from "../../src/Database";
import type { AutodeleteRule } from "../../src/Database";

vi.mock("../../src/fancy/lib/TimedEventsAt2", () => ({
	cancelDeletesInChannel: async () => 0,
}));
const { autodeleteAllowed } = await import("../../src/autodeletePause");

const WINDOW_MS = 5 * 60 * 1000;
const rule: AutodeleteRule = {
	id: 1,
	type: "channel",
	channel: "100",
	duration: 1000,
};

/** A Database whose setAutodeletePaused finishes when the test says so. */
function slowDb() {
	const writes: { paused: boolean; done: (changed: boolean) => void }[] = [];
	const db = {
		setAutodeletePaused: (_id: number, _c: string, paused: boolean) =>
			new Promise<boolean>((done) => writes.push({ paused, done })),
	} as unknown as Database;
	return { db, writes };
}

describe("autodeleteAllowed", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("KNOWN BUG: a match while the pause is being stored still queues a delete", async () => {
		vi.useFakeTimers();
		const { db, writes } = slowDb();
		const allowed = (guild: string) =>
			autodeleteAllowed(db, guild, rule, "100", false);
		for (let i = 0; i < 4; i++) expect(await allowed("g1")).toBe(true);
		vi.advanceTimersByTime(WINDOW_MS);
		const pausing = allowed("g1");
		await vi.waitFor(() => expect(writes).toHaveLength(1));
		// the rule read for this message doesn't say paused yet: the write hasn't landed
		expect(await allowed("g1")).toBe(true);
		writes[0].done(true);
		expect(await pausing).toBe(false);
	});
});
