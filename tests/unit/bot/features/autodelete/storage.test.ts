// src/bot/features/autodelete/storage.ts: how a stored rule is read.

import { describe, expect, it } from "vitest";
import {
	MAX_AFTER_MS,
	RULE,
} from "../../../../../src/bot/features/autodelete/storage";

const stored = (afterMs: number) => ({
	type: "delete",
	id: 1,
	channels: [],
	users: [],
	roles: [],
	messages: { type: "all" },
	afterMs,
});

describe("stored autodelete rules", () => {
	it("a wait over the maximum is read as the maximum", () => {
		const problems: string[] = [];
		expect(RULE(stored(1e20), "rule", problems)).toMatchObject({
			afterMs: MAX_AFTER_MS,
		});
		expect(problems).toEqual([]);
	});
	it("a wait within it is read as stored", () => {
		expect(RULE(stored(90_000), "rule", [])).toMatchObject({
			afterMs: 90_000,
		});
	});
});
