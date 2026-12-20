// src/bot/features/autodelete/storage.ts: how a stored rule is read.

import { describe, expect, it } from "vitest";
import {
	MAX_AFTER_MS,
	RULE,
} from "../../../../../src/bot/features/autodelete/storage";
import { arrayOf } from "../../../../../src/db/stored-json";

const stored = (afterMs: number, more: object = {}) => ({
	type: "delete",
	id: 1,
	channels: [],
	users: [],
	roles: [],
	messages: { type: "all" },
	afterMs,
	...more,
});

describe("stored autodelete rules", () => {
	it("a rule that waits longer than the maximum is left out, not shortened", () => {
		const problems: string[] = [];
		expect(
			arrayOf(RULE)(
				[stored(MAX_AFTER_MS + 1), { ...stored(90_000), id: 2 }],
				"rules",
				problems,
			),
		).toMatchObject([{ id: 2, afterMs: 90_000 }]);
		expect(problems).toEqual(["rules[0]: none of its forms"]);
	});
	it("a wait within it is read as stored, the maximum too", () => {
		expect(RULE(stored(90_000), "rule", [])).toMatchObject({
			afterMs: 90_000,
		});
		expect(RULE(stored(MAX_AFTER_MS), "rule", [])).toMatchObject({
			afterMs: MAX_AFTER_MS,
		});
	});
	it("only right in its channels: as stored, and off when unset", () => {
		expect(
			RULE(stored(1000, { exactChannels: true }), "rule", []),
		).toMatchObject({ exactChannels: true });
		expect(RULE(stored(1000), "rule", [])).toMatchObject({
			exactChannels: false,
		});
	});
});
