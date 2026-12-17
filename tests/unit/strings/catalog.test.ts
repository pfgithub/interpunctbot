// scripts/strings/catalog.mts: the entries of the catalogs, by key, each its code.
import fs from "node:fs";
import { afterEach, expect, test } from "vitest";
import { readCatalog, tokensOf } from "../../../scripts/strings/catalog.mts";
import { catalogRepo } from "./fixture.ts";

let root = "";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function read(strings: string) {
	root = catalogRepo(strings);
	return readCatalog({ root }).map((e) => ({
		key: e.key,
		source: e.source,
		...(e.note ? { note: e.note } : {}),
	}));
}

test("each entry is its key and its whole code; a function beside the catalog is one too", () => {
	expect(
		read(`
const plural = pluralsOf("en");
/** "a, b" */
const list = (items: Text[]) => items.reduce((a, b) => md\`\${a}, \${b}\`);
export const en = defineCatalog({
	/** the panel */
	panel: {
		/** its title */
		title: "Rules",
		count: (n: number) => plural(n, { one: md\`\${n} rule\`, other: md\`\${n} rules\` }),
		mode(on: boolean) {
			return on ? "On" : "Off";
		},
		names: list,
	},
});
`),
	).toEqual([
		{
			key: "x@list",
			source: "(items: Text[]) => items.reduce((a, b) => md`${a}, ${b}`)",
			note: '"a, b"',
		},
		{
			key: "x.panel.title",
			source: '"Rules"',
			note: "the panel › its title",
		},
		{
			key: "x.panel.count",
			source: "(n: number) => plural(n, { one: md`${n} rule`, other: md`${n} rules` })",
			note: "the panel",
		},
		{
			key: "x.panel.mode",
			source: 'mode(on: boolean) {\n\t\t\treturn on ? "On" : "Off";\n\t\t}',
			note: "the panel",
		},
	]);
});

test("code with no text in it isn't a string to review", () => {
	expect(
		read(`
const plural = pluralsOf("en");
export const en = defineCatalog({
	both: (a: Text, b: Text) => md\`\${a} \${b}\`,
	number: (n: number) => plain\`\${n.toLocaleString("en-US", { style: "percent" })}\`,
	pick: (k: "a" | "b") => (k === "a" ? "A" : ""),
	words: ["one", "two"],
});
`).map((e) => e.key),
	).toEqual(["x.pick", "x.words"]);
});

test("code compares by its tokens: spaces, comments and a last comma don't count", () => {
	expect(tokensOf("f(a, b) => md`x ${a}  y`")).toBe(
		tokensOf("f(\n\ta,\n\tb, // why\n) =>\n\tmd`x ${a}  y`"),
	);
	expect(tokensOf("md`x ${a} y`")).not.toBe(tokensOf("md`x ${a}  y`"));
	expect(tokensOf("md`a ${`b ${c}`} d`")).toBe(
		tokensOf("md`a ${ `b ${ c }` } d`"),
	);
});
