// src/lib/seeded-random.ts: the same seed gives the same numbers in [0, 1).

import { describe, expect, it } from "vitest";
import { seededRandom } from "../../../src/lib/seeded-random";

describe("seededRandom", () => {
	it("repeats for a seed, differs between seeds, and stays in [0, 1)", () => {
		const take = (seed: number) => {
			const next = seededRandom(seed);
			return Array.from({ length: 1000 }, () => next());
		};
		const a = take(1);
		expect(take(1)).toEqual(a);
		expect(take(2)).not.toEqual(a);
		expect(a.every((n) => n >= 0 && n < 1)).toBe(true);
		// spread over the range, not stuck in one part of it
		expect(a.filter((n) => n < 0.5).length).toBeGreaterThan(400);
		expect(a.filter((n) => n < 0.5).length).toBeLessThan(600);
	});
});
