// src/lib/errors.ts: running a promise and keeping its error with an id.

import { describe, expect, it } from "vitest";
import { ilt } from "../../src/lib/errors";

describe("ilt", () => {
	it("gives the result, or the error with an id", async () => {
		expect(await ilt(Promise.resolve(3), false)).toEqual({
			result: 3,
			error: undefined,
		});
		const { error } = await ilt(Promise.reject(new Error("no")), false);
		expect(error?.message).toBe("no");
		expect(error?.errorCode).toMatch(/^[0-9a-z]+$/);
	});

	it("wraps a rejection that isn't an object", async () => {
		// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- what's tested
		const { error } = await ilt(Promise.reject("text"), false);
		expect(error?.message).toBe("primitive error: text");
	});

	it("wraps a rejection with null", async () => {
		// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- what's tested
		const { error } = await ilt(Promise.reject(null), false);
		expect(error?.message).toBe("primitive error: null");
	});
});
