// scripts/strings/catalog.mts: the strings of the catalogs, by key.
import fs from "node:fs";
import { afterEach, expect, test } from "vitest";
import { readCatalog } from "../../../scripts/strings/catalog.mts";
import { catalogRepo } from "./fixture.ts";

let root = "";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function read(strings: string) {
	root = catalogRepo(strings);
	return readCatalog({ root }).map((e) => ({
		id: e.id,
		text: e.text,
		...(e.note ? { note: e.note } : {}),
	}));
}

test("each entry is named by its key, with its values by name", () => {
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
		isNow: (channel: Text, n: number) => md\`Slowmode in \${channel} is \${n.toLocaleString("en-US")} now.\`,
		count: (n: number) => plural(n, { one: md\`\${n} rule\`, other: md\`\${n} rules\` }),
		mode: (on: boolean) => (on === "x" ? "On" : ""),
		names: list,
	},
});
`),
	).toEqual([
		{ id: "x@list", text: "${a}, ${b}", note: '"a, b"' },
		{ id: "x.panel.title", text: "Rules", note: "the panel › its title" },
		{
			id: "x.panel.isNow",
			text: 'Slowmode in ${channel} is ${n.toLocaleString("en-US")} now.',
			note: "the panel",
		},
		{ id: "x.panel.count#1", text: "${n} rule", note: "the panel" },
		{ id: "x.panel.count#2", text: "${n} rules", note: "the panel" },
		{ id: "x.panel.mode", text: "On", note: "the panel" },
	]);
});

test("a value with text of its own is ${…}, and that text is a string too", () => {
	expect(
		read(
			'export const en = defineCatalog({ a: (who?: Text) => md`Deletes${who ? md` from ${who}` : ""}.` });',
		).map((e) => [e.id, e.text]),
	).toEqual([
		["x.a#1", "Deletes${…}."],
		["x.a#2", " from ${who}"],
	]);
});

test("strings that are code aren't strings to review", () => {
	expect(
		read(`
export const en = defineCatalog({
	both: (a: Text, b: Text) => md\`\${a} \${b}\`,
	number: (n: number) => plain\`\${n.toLocaleString("en-US", { style: "percent" })}\`,
	pick: (k: "a" | "b") => (k === "a" ? "A" : ""),
	words: ["one", "two"],
});
`).map((e) => e.id),
	).toEqual(["x.pick", "x.words#1", "x.words#2"]);
});
