// The components editor's undo history (demo/ui/editor/history.ts).

import { describe, expect, it } from "vitest";
import { createHistory } from "../../../../../demo/ui/editor/history";

describe("the editor's undo history", () => {
	it("undoes and redoes each change, and stops at either end", () => {
		const h = createHistory();
		h.record("a", { nowMs: 0 });
		h.record("b", { nowMs: 5000 });
		h.record("c", { nowMs: 10000 });
		expect(h.travel(-1)).toBe("b");
		expect(h.travel(-1)).toBe("a");
		expect(h.travel(-1)).toBeUndefined();
		expect(h.travel(1)).toBe("b");
		expect(h.travel(1)).toBe("c");
		expect(h.travel(1)).toBeUndefined();
	});

	it("typing in one field within a second is one step; another field or a pause is a new one", () => {
		const h = createHistory();
		h.record("", { nowMs: 0 });
		h.record("h", { key: "title", nowMs: 100 });
		h.record("hi", { key: "title", nowMs: 600 });
		h.record("hi!", { key: "title", nowMs: 1200 });
		// a pause of a second
		h.record("hi!!", { key: "title", nowMs: 2500 });
		// another field
		h.record("hi!!+", { key: "body", nowMs: 2600 });
		expect(h.travel(-1)).toBe("hi!!");
		expect(h.travel(-1)).toBe("hi!");
		expect(h.travel(-1)).toBe("");
	});

	it("a change after an undo drops what was undone", () => {
		const h = createHistory();
		h.record("a", { nowMs: 0 });
		h.record("b", { nowMs: 5000 });
		h.travel(-1);
		h.record("c", { nowMs: 10000 });
		expect(h.travel(1)).toBeUndefined();
		expect(h.travel(-1)).toBe("a");
	});

	it("the same state again records nothing; after an undo or breakStep, typing is a new step", () => {
		const h = createHistory();
		expect(h.record("a", { nowMs: 0 })).toBe(true);
		expect(h.record("a", { nowMs: 10 })).toBe(false);
		h.record("ab", { key: "f", nowMs: 20 });
		h.breakStep();
		h.record("abc", { key: "f", nowMs: 30 });
		expect(h.travel(-1)).toBe("ab");
	});
});
