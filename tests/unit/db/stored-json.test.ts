// Reading stored JSON (src/db/stored-json.ts): text (SQLite) or already parsed (Postgres);
// a list item or map entry that doesn't fit is left out and the rest kept; a value whose
// required parts don't fit, or that isn't JSON, gives the fallback; each problem is
// reported once a process, with paths and never the values.

import { describe, expect, it, vi } from "vitest";

const reports: string[] = [];
vi.mock("../../../src/observability/report-error", () => ({
	reportError: (_guild: string, _source: string, e: Error) =>
		reports.push(e.message),
}));

const {
	absent,
	arrayOf,
	literal,
	number,
	object,
	oneOf,
	readStored,
	recordOf,
	string,
} = await import("../../../src/db/stored-json");

const RULES = object({
	rules: arrayOf(
		oneOf(
			object({ type: literal("prefix"), prefix: string }),
			object({ type: literal("user"), user: string }),
		),
	),
	nextID: number,
});
const fallback = () => ({ rules: [], nextID: 1 });

describe("readStored", () => {
	it("reads text and parsed values alike; unset is the fallback", () => {
		const value = { rules: [{ type: "user", user: "1" }], nextID: 2 };
		expect(
			readStored(JSON.stringify(value), RULES, {
				fallback: fallback(),
				where: "t.a",
			}),
		).toEqual(value);
		expect(
			readStored(value, RULES, { fallback: fallback(), where: "t.a" }),
		).toEqual(value);
		for (const unset of [null, undefined, ""])
			expect(
				readStored(unset, RULES, {
					fallback: fallback(),
					where: "t.a",
				}),
			).toEqual(fallback());
		expect(reports).toEqual([]);
	});

	it("a list item that doesn't fit is left out, the rest kept, and it's reported once", () => {
		const stored = JSON.stringify({
			rules: [
				{ type: "prefix", prefix: "!" },
				{ type: "prefix", prefix: 5 },
				{ type: "other" },
			],
			nextID: 3,
			extra: "kept",
		});
		const read = () =>
			readStored(stored, RULES, {
				fallback: fallback(),
				where: "t.b",
				guildId: "42",
			});
		expect(read()).toEqual({
			rules: [{ type: "prefix", prefix: "!" }],
			nextID: 3,
			extra: "kept",
		});
		read();
		expect(reports.splice(0)).toEqual([
			"t.b doesn't fit: t.b.rules[1]: none of its forms; t.b.rules[2]: none of its forms",
		]);
	});

	it("required parts that don't fit, or text that isn't JSON: the fallback", () => {
		expect(
			readStored({ rules: [], nextID: "2" }, RULES, {
				fallback: fallback(),
				where: "t.c",
			}),
		).toEqual(fallback());
		expect(
			readStored("{oops", RULES, { fallback: fallback(), where: "t.d" }),
		).toEqual(fallback());
		// the message has the length, not the text
		expect(reports.splice(0)).toEqual([
			"t.c doesn't fit: t.c.nextID: not a number",
			"t.d: malformed JSON (5 chars)",
		]);
	});

	it("optional fields that don't fit are left out; maps are null-prototype", () => {
		const check = recordOf(object({}, { message: string }));
		const read = readStored(
			{ "1": { message: "hi" }, "2": { message: 3 }, "3": "no" },
			check,
			{ fallback: {}, where: "t.e" },
		);
		expect(Object.getPrototypeOf(read)).toBeNull();
		expect({ ...read }).toEqual({ "1": { message: "hi" }, "2": {} });
		expect(reports.splice(0)).toEqual([
			"t.e doesn't fit: t.e[…].message: not a string; t.e[…]: not an object",
		]);
	});

	it("absent tells apart a union's forms by a field the other has", () => {
		const page = object({ draft: object({ role: string }) });
		const list = object({}, { draft: absent });
		const state = oneOf(page, list);
		const problems: string[] = [];
		expect(state({ draft: { role: "1" } }, "s", problems)).toEqual({
			draft: { role: "1" },
		});
		expect(state({}, "s", problems)).toEqual({});
		expect(problems).toEqual([]);
		// a draft that doesn't fit: read as the list, without it, and reported
		expect(state({ draft: { role: 5 } }, "s", problems)).toEqual({});
		expect(problems).toEqual(["s.draft: not expected here"]);
	});
});
