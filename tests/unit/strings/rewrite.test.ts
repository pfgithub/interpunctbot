// scripts/strings/rewrite.mts: writing an entry's new code back into its strings file.
import fs from "node:fs";
import { afterEach, expect, test } from "vitest";
import { readCatalog } from "../../../scripts/strings/catalog.mts";
import {
	dedent,
	reindent,
	rewrite,
} from "../../../scripts/strings/rewrite.mts";
import { catalogRepo, readStrings } from "./fixture.ts";

let root = "";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

test("the code goes in place of the entry's", () => {
	root = catalogRepo(
		'export const en = defineCatalog({ a: "Hi.", b: "B" });',
	);
	rewrite(root, readCatalog({ root })[0]!, "(n: number) => md`Hi ${n}.`");
	expect(readStrings(root)).toBe(
		'export const en = defineCatalog({ a: (n: number) => md`Hi ${n}.`, b: "B" });',
	);
});

test("a file changed since it was read is refused", () => {
	root = catalogRepo('export const en = defineCatalog({ a: "Same." });');
	const e = readCatalog({ root })[0]!;
	rewrite(root, e, '"Changed."');
	expect(() => rewrite(root, e, '"Again."')).toThrow(/changed while/);
});

test("the review edits the code without its place's indentation, and puts it back", () => {
	const file =
		"export const en = defineCatalog({\n\ta: {\n\t\tb: (n: number) =>\n\t\t\tplural(n, {\n\n\t\t\t\tone: md`${n} rule`,\n\t\t\t}),\n\t},\n});\n";
	root = catalogRepo(file);
	const e = readCatalog({ root })[0]!;
	expect(dedent(file, e)).toEqual({
		code: "(n: number) =>\n\tplural(n, {\n\n\t\tone: md`${n} rule`,\n\t})",
		indent: "\t\t",
	});
	expect(
		reindent(
			"(n: number) =>\n\tplural(n, {\n\n\t\tone: md`${n} rule`,\n\t})",
			"\t\t",
		),
	).toBe(e.source);
});

test("code whose lines don't all have the indentation (a template's text) stays as it is", () => {
	const file = "export const en = defineCatalog({\n\ta: md`one\ntwo`,\n});\n";
	root = catalogRepo(file);
	const e = readCatalog({ root })[0]!;
	expect(dedent(file, e)).toEqual({ code: "md`one\ntwo`", indent: "" });
});
