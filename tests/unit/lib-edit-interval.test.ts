// src/lib/edit-interval.ts: a callback rerun on an interval, never two at once.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setEditInterval } from "../../src/lib/edit-interval";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
});

describe("setEditInterval", () => {
	it("runs now, then every interval after the run finishes", async () => {
		let runs = 0;
		const interval = setEditInterval(async () => {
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

	it("stops when end() is called during a run", async () => {
		let runs = 0;
		const interval = setEditInterval(async () => {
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
		setEditInterval(async () => {
			runs++;
			throw new Error("Unknown Message");
		}, 1000);
		await vi.advanceTimersByTimeAsync(5000);
		expect(runs).toBe(1);
	});
});
