// scripts/strings/rewrite.mts: writing a string's new text back into its catalog.
import fs from "node:fs";
import { afterEach, expect, test } from "vitest";
import { readCatalog } from "../../../scripts/strings/catalog.mts";
import { rewrite } from "../../../scripts/strings/rewrite.mts";
import { catalogRepo, readStrings } from "./fixture.ts";

let root = "";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function edit(value: string, to: string): string {
	root = catalogRepo(`export const en = defineCatalog({ a: ${value} });`);
	rewrite(root, readCatalog({ root })[0]!, to);
	return /a: (.*) \}\);$/s.exec(readStrings(root))![1]!;
}

test("a string keeps its quotes, escaped as needed", () => {
	expect(edit(`"Try again."`, 'Say "again"\nplease.')).toBe(
		String.raw`"Say \"again\"\nplease."`,
	);
	expect(edit(`'Try again.'`, "It's fine.")).toBe(String.raw`'It\'s fine.'`);
});

test("a template's values go where the text names them, and its newlines stay as written", () => {
	expect(edit("md`Only ${a} can ${b}.`", "${b} is for ${a} only.")).toBe(
		"md`${b} is for ${a} only.`",
	);
	expect(edit("plain`a ${x}\nb`", "c `d`\n${x}")).toBe(
		"plain`c \\`d\\`\n${x}`",
	);
});

test("a template's text must keep each value once", () => {
	root = catalogRepo(
		"export const en = defineCatalog({ a: md`Hi ${name}.` });",
	);
	const e = readCatalog({ root })[0]!;
	expect(() => rewrite(root, e, "Hi.")).toThrow(
		/needs every value: \$\{name\}/,
	);
	expect(() => rewrite(root, e, "Hi ${nme}.")).toThrow(/\$\{nme\} isn't one/);
	expect(() => rewrite(root, e, "${name} ${name}")).toThrow(/more times/);
	expect(readStrings(root)).toBe(
		"export const en = defineCatalog({ a: md`Hi ${name}.` });",
	);
});

test("a file changed since it was read is refused", () => {
	root = catalogRepo('export const en = defineCatalog({ a: "Same." });');
	const e = readCatalog({ root })[0]!;
	rewrite(root, e, "Changed.");
	expect(readStrings(root)).toBe(
		'export const en = defineCatalog({ a: "Changed." });',
	);
	expect(() => rewrite(root, e, "Again.")).toThrow(/changed while/);
});
