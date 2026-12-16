// src/lib/every.ts: a first run (now, later or none), then one every interval, until stopped.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { every } from "../../../src/lib/every";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("without a first run: every interval from now", () => {
	const fn = vi.fn();
	const stop = every(1000, fn);
	expect(fn).toHaveBeenCalledTimes(0);
	vi.advanceTimersByTime(2500);
	expect(fn).toHaveBeenCalledTimes(2);
	stop();
	vi.advanceTimersByTime(5000);
	expect(fn).toHaveBeenCalledTimes(2);
});

test("a first run at 0 is right away, before every returns", () => {
	const fn = vi.fn();
	const stop = every(1000, fn, 0);
	expect(fn).toHaveBeenCalledTimes(1);
	vi.advanceTimersByTime(1000);
	expect(fn).toHaveBeenCalledTimes(2);
	stop();
});

test("a later first run, and the interval still counted from now", () => {
	const fn = vi.fn();
	const stop = every(1000, fn, 300);
	vi.advanceTimersByTime(300);
	expect(fn).toHaveBeenCalledTimes(1);
	vi.advanceTimersByTime(700);
	expect(fn).toHaveBeenCalledTimes(2);
	stop();
	vi.advanceTimersByTime(5000);
	expect(fn).toHaveBeenCalledTimes(2);
});

test("stopping before the first run cancels it", () => {
	const fn = vi.fn();
	every(1000, fn, 300)();
	vi.advanceTimersByTime(5000);
	expect(fn).not.toHaveBeenCalled();
});
