// src/jobs/expected-discord-errors.ts: the Discord errors a timed event doesn't report.

import { describe, expect, it } from "vitest";
import { isExpectedDiscordError } from "../../../src/jobs/expected-discord-errors";

const discordError = (code: number) =>
	Object.assign(new Error("Discord said no"), { code });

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
