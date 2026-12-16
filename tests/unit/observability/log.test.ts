// src/observability/log.ts: how a line and its fields are written for journald.

import { describe, expect, it } from "vitest";
import { formatLine, journalText } from "../../../src/observability/log";

describe("formatLine", () => {
	it("prints key=value fields, quoting where needed, errors as their message", () => {
		expect(
			formatLine("left guild", { guild: "123", n: 2, skip: undefined })
				.line,
		).toBe("left guild guild=123 n=2");
		expect(formatLine("x", { why: "a b", q: 'say "hi"' }).line).toBe(
			`x why="a b" q="say \\"hi\\""`,
		);
		const r = formatLine("failed", { err: new TypeError("bad thing") });
		expect(r.line).toBe(`failed err="TypeError: bad thing"`);
		expect(r.stack).toMatch(/^\s+at /);
	});
	it("prints an err field that isn't an Error as its JSON, and never throws", () => {
		expect(formatLine("failed", { err: { code: 5 } }).line).toBe(
			`failed err="{\\"code\\":5}"`,
		);
		expect(formatLine("failed", { err: "text" }).line).toBe(
			"failed err=text",
		);
		const cycle: Record<string, unknown> = {};
		cycle.self = cycle;
		expect(formatLine("failed", { err: cycle, n: { big: 1n } }).line).toBe(
			`failed err="[object Object]" n="[object Object]"`,
		);
	});
});

describe("journalText", () => {
	it("prefixes every line with the priority and tags the first with the process", () => {
		expect(
			journalText("error", "failed err=x\n    at f\n    at g", "2"),
		).toBe("<3>failed err=x process=2\n<3>    at f\n<3>    at g\n");
		expect(journalText("info", "hi", "")).toBe("<6>hi\n");
	});
});
