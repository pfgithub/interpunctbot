// src/lib/discord-errors.ts: reading Discord's error code off a thrown value.

import { describe, expect, it } from "vitest";
import {
	discordErrorCode,
	isExpectedDiscordError,
} from "../../src/lib/discord-errors";

const discordError = (code: number) =>
	Object.assign(new Error("Discord said no"), { code });

describe("discordErrorCode", () => {
	it("is the numeric code of a Discord API error", () => {
		expect(discordErrorCode(discordError(10008))).toBe(10008);
	});
	it("is undefined for anything else", () => {
		expect(discordErrorCode(new Error("x"))).toBeUndefined();
		// a Node system error's code is a string
		expect(
			discordErrorCode(Object.assign(new Error("x"), { code: "ENOENT" })),
		).toBeUndefined();
		expect(discordErrorCode(null)).toBeUndefined();
		expect(discordErrorCode("text")).toBeUndefined();
	});
});

describe("isExpectedDiscordError", () => {
	it("is true for a target that is gone or out of reach", () => {
		for (const code of [10003, 10008, 10013, 40033, 50001, 50007, 50013])
			expect(isExpectedDiscordError(discordError(code))).toBe(true);
	});
	it("is false for other errors", () => {
		expect(isExpectedDiscordError(discordError(50035))).toBe(false);
		expect(isExpectedDiscordError(new Error("x"))).toBe(false);
	});
});
