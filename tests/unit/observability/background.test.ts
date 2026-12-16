// src/observability/background.ts: settling a promise into its result or its error.

import { describe, expect, it } from "vitest";
import { settle } from "../../../src/observability/background";

describe("settle", () => {
	it("gives the result, or the error", async () => {
		expect(await settle(Promise.resolve(3))).toEqual({
			result: 3,
			error: undefined,
		});
		const { error } = await settle(Promise.reject(new Error("no")));
		expect(error?.message).toBe("no");
	});

	it("wraps a rejection that isn't an object", async () => {
		// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- what's tested
		const { error } = await settle(Promise.reject("text"));
		expect(error?.message).toBe("primitive error: text");
	});

	it("wraps a rejection with null", async () => {
		// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- what's tested
		const { error } = await settle(Promise.reject(null));
		expect(error?.message).toBe("primitive error: null");
	});

	it("wraps an object that isn't an Error, keeping it as the cause", async () => {
		const thrown = { code: 5 };
		// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- what's tested
		const { error } = await settle(Promise.reject(thrown));
		expect(error).toBeInstanceOf(Error);
		expect(error?.message).toBe('non-Error object: {"code":5}');
		expect(error?.cause).toBe(thrown);
	});
});
