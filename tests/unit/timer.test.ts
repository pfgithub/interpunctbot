import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTimer } from "../../src/lib/timer";

describe("createTimer", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("runs each callback once its time is up, then over() resolves", async () => {
		const ran: string[] = [];
		const timer = createTimer(
			[1000, async () => void ran.push("a")],
			[2000, async () => void ran.push("b")],
		);
		let over = false;
		void timer.over().then(() => (over = true));
		await vi.advanceTimersByTimeAsync(1000);
		expect(ran).toEqual(["a"]);
		expect(over).toBe(false);
		await vi.advanceTimersByTimeAsync(1000);
		expect(ran).toEqual(["a", "b"]);
		expect(over).toBe(true);
	});

	it("reset starts every time again", async () => {
		const ran: number[] = [];
		const timer = createTimer([
			1000,
			async () => void ran.push(Date.now()),
		]);
		await vi.advanceTimersByTimeAsync(900);
		timer.reset();
		await vi.advanceTimersByTimeAsync(900);
		expect(ran).toEqual([]);
		await vi.advanceTimersByTimeAsync(100);
		expect(ran).toHaveLength(1);
	});

	it("end() before anyone waits: over() still resolves, nothing runs", async () => {
		const ran: string[] = [];
		const timer = createTimer([1000, async () => void ran.push("a")]);
		timer.end();
		await timer.over();
		await vi.advanceTimersByTimeAsync(2000);
		expect(ran).toEqual([]);
	});

	it("KNOWN BUG: every reset clears all the timers it ever made", () => {
		const timer = createTimer(
			[1000, async () => {}],
			[2000, async () => {}],
		);
		const clear = vi.spyOn(globalThis, "clearTimeout");
		const clearedPerReset: number[] = [];
		for (let i = 0; i < 4; i++) {
			clear.mockClear();
			timer.reset();
			clearedPerReset.push(clear.mock.calls.length);
		}
		// the list of timers keeps every timer made, so it only grows
		expect(clearedPerReset).toEqual([2, 4, 6, 8]);
		timer.end();
	});
});
