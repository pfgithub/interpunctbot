// src/bot/features/fun/names.ts: the name award pads by, when Discord can't give it.

import { describe, expect, it } from "vitest";
import { displayName } from "../../../src/bot/features/fun/names";
import { testCtx } from "../../../src/bot/framework/testing";

describe("displayName", () => {
	it("nickname, display name or username; empty when the lookup fails", async () => {
		const ctx = testCtx();
		const failing = {
			...ctx,
			discord: {
				...ctx.discord,
				member: async () => {
					throw Object.assign(new Error("Internal Server Error"), {
						status: 500,
					});
				},
			},
		};
		expect(await displayName(failing, "1", "5")).toBe("");
		const named = testCtx({
			members: {
				"1/5": {
					user: { id: "5", username: "u", globalName: "G" },
					nick: undefined,
					joinedAt: 0,
					roles: [],
				},
			},
			users: { "6": { id: "6", username: "six", globalName: undefined } },
		});
		expect(await displayName(named, "1", "5")).toBe("G");
		expect(await displayName(named, "1", "6")).toBe("six");
	});
});
