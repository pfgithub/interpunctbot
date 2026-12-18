// scripts/strings/flags.mts: strings/flags.txt, the strings flagged in the review to come back to.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FLAGS, readFlags, setFlag } from "../../../scripts/strings/flags.mts";

let root: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-flags-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

test("nothing is flagged without the file", () => {
	expect(readFlags(root)).toEqual(new Map());
});

test("flags are kept in the catalogs' order, a gone key's last, and a blank note clears one", () => {
	const keys = ["a.first", "a.second", "b.third"];
	setFlag(
		root,
		keys,
		"b.third",
		"needs rework in the code:\nthe form loses it",
	);
	setFlag(root, keys, "gone.key", "moved somewhere");
	setFlag(root, keys, "a.first", "  too long  ");
	expect([...readFlags(root)]).toEqual([
		["a.first", "too long"],
		["b.third", "needs rework in the code:\nthe form loses it"],
		["gone.key", "moved somewhere"],
	]);
	expect(fs.readFileSync(path.join(root, FLAGS), "utf8")).toContain(
		'a.first\t"too long"\n',
	);
	setFlag(root, keys, "a.first", "a new note");
	expect(readFlags(root).get("a.first")).toBe("a new note");
	setFlag(root, keys, "a.first", " ");
	setFlag(root, keys, "b.third", "");
	expect([...readFlags(root).keys()]).toEqual(["gone.key"]);
	setFlag(root, keys, "gone.key", "");
	expect(fs.existsSync(path.join(root, FLAGS))).toBe(false);
});
