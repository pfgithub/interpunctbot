// scripts/strings/flags.mts: strings/flags.txt, the examples flagged in the review to come back to.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FLAGS, readFlags, setFlag } from "../../../scripts/strings/flags.mts";

import type { Context } from "../../../scripts/strings/contexts.mts";
import { exampleAt } from "../../../demo/ui/review/examples.ts";

let root: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-flags-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

test("nothing is flagged without the file", () => {
	expect(readFlags(root)).toEqual([]);
});

test("flags are per example, in the catalogs' order, a gone key's last, and a blank note clears one", () => {
	const keys = ["a.first", "a.second", "b.third"];
	const at = (key: string, label: string, n: number, note: string) => ({
		key,
		test: label,
		n,
		note,
		text: `${key} in ${label}`,
	});
	setFlag(
		root,
		keys,
		at("b.third", "t2", 0, "needs rework in the code:\nthe form loses it"),
	);
	setFlag(root, keys, at("gone.key", "t1", 0, "moved somewhere"));
	setFlag(root, keys, at("a.first", "t1", 1, "  too long  "));
	setFlag(root, keys, at("a.first", "t1", 0, "reads oddly here"));
	expect(readFlags(root).map((f) => [f.key, f.n, f.note])).toEqual([
		["a.first", 0, "reads oddly here"],
		["a.first", 1, "too long"],
		["b.third", 0, "needs rework in the code:\nthe form loses it"],
		["gone.key", 0, "moved somewhere"],
	]);
	expect(fs.readFileSync(path.join(root, FLAGS), "utf8")).toContain(
		'a.first\t{"test":"t1","n":1,"note":"too long","text":"a.first in t1"}\n',
	);
	setFlag(root, keys, at("a.first", "t1", 1, "a new note"));
	expect(readFlags(root).filter((f) => f.key === "a.first")).toHaveLength(2);
	expect(readFlags(root)[1]!.note).toBe("a new note");
	setFlag(root, keys, at("a.first", "t1", 0, " "));
	setFlag(root, keys, at("a.first", "t1", 1, ""));
	setFlag(root, keys, at("b.third", "t2", 0, ""));
	expect(readFlags(root).map((f) => f.key)).toEqual(["gone.key"]);
	setFlag(root, keys, at("gone.key", "t1", 0, ""));
	expect(fs.existsSync(path.join(root, FLAGS))).toBe(false);
});

test("an example is known by its test and which of the string's examples from that test it is", () => {
	const all = ["t1", "t2", "t1", "t1"].map((label) => ({ label }) as Context);
	expect(exampleAt(all, [0, 1, 3], 3)).toEqual({ test: "t1", n: 1 });
	expect(exampleAt(all, [0, 1, 2, 3], 3)).toEqual({ test: "t1", n: 2 });
	expect(exampleAt(all, [0, 1, 3], 1)).toEqual({ test: "t2", n: 0 });
});
