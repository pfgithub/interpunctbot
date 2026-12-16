// src/lib/discord-errors.ts: reading Discord's error code off a thrown value.

import { describe, expect, it } from "vitest";
import { discordErrorCode } from "../../../src/lib/discord-errors";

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
