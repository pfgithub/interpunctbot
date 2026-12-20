// src/bot/framework/fill-member.ts: texts cut to fit once filled in.

import { describe, expect, it } from "vitest";
import { fitToPost } from "../../../../src/bot/framework/fill-member";

describe("fitToPost", () => {
	it("keeps a text that fits as it is", () => {
		const text = "a".repeat(2000);
		expect(fitToPost(text)).toBe(text);
		expect(fitToPost("hello", 5)).toBe("hello");
	});

	it("cuts a longer one with … at the end, within the room", () => {
		const out = fitToPost("a".repeat(2001));
		expect(out).toBe("a".repeat(1999) + "…");
		expect(out.length).toBe(2000);
	});

	it("cuts at the end of a word, unless the word is very long", () => {
		expect(fitToPost("hello wonderful world", 12)).toBe("hello…");
		expect(fitToPost("x " + "y".repeat(300), 200)).toBe(
			"x " + "y".repeat(197) + "…",
		);
	});

	it("never inside a mention, a custom emoji or a timestamp", () => {
		for (const tail of [
			"<@123456789012345678>",
			"<:wave:123456>",
			"<t:1700000000:R>",
		])
			expect(fitToPost("hi" + tail + "!", 10)).toBe("hi…");
		// a < that starts none of them is cut like any text
		expect(fitToPost("a<b " + "c".repeat(20), 5)).toBe("a<b…");
	});

	it("closes a code block it cuts open; no backslash before the …", () => {
		const out = fitToPost("```\n" + "code ".repeat(20) + "\n```", 40);
		expect(out.endsWith("…\n```")).toBe(true);
		expect(out.length).toBeLessThanOrEqual(40);
		expect(fitToPost("one\\\\ " + "two ".repeat(10), 7)).toBe("one…");
	});

	it("doesn't split an emoji's surrogate pair", () => {
		expect(fitToPost("aaa😀😀", 5)).toBe("aaa…");
	});
});
