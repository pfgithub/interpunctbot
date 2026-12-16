// src/bot/framework/repeat-edits.ts: a callback rerun on an interval, never two at once.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { repeatEdits } from "../../../../src/bot/framework/repeat-edits";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

describe("repeatEdits", () => {
	it("runs now, then every interval after the run finishes", async () => {
		let runs = 0;
		const interval = repeatEdits(async () => {
			runs++;
		}, 1000);
		await vi.advanceTimersByTimeAsync(0);
		expect(runs).toBe(1);
		await vi.advanceTimersByTimeAsync(1000);
		expect(runs).toBe(2);
		interval.end();
		await vi.advanceTimersByTimeAsync(5000);
		expect(runs).toBe(2);
	});

	it("waits for the first run when given a first delay", async () => {
		let runs = 0;
		const interval = repeatEdits(
			async () => {
				runs++;
			},
			1000,
			3000,
		);
		await vi.advanceTimersByTimeAsync(2999);
		expect(runs).toBe(0);
		await vi.advanceTimersByTimeAsync(1);
		expect(runs).toBe(1);
		await vi.advanceTimersByTimeAsync(1000);
		expect(runs).toBe(2);
		interval.end();
	});

	it("stops when end() is called during a run", async () => {
		let runs = 0;
		const interval = repeatEdits(async () => {
			runs++;
			if (runs === 2) interval.end();
		}, 1000);
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(1000);
		expect(runs).toBe(2);
		await vi.advanceTimersByTimeAsync(5000);
		expect(runs).toBe(2);
	});

	it("a run that throws stops the edits", async () => {
		let runs = 0;
		repeatEdits(async () => {
			runs++;
			throw new Error("Unknown Message");
		}, 1000);
		await vi.advanceTimersByTimeAsync(5000);
		expect(runs).toBe(1);
	});
});
