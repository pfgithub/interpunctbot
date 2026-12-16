// scripts/strings/trees.mts: which catalog string each part of a recorded tree is.
import { expect, test } from "vitest";
import { StringIds } from "../../../scripts/strings/trees.mts";
import type { Entry } from "../../../scripts/strings/catalog.mts";
import type { TextNode } from "../../../src/bot/framework/text-tree.ts";

const entry = (id: string, text: string): Entry => ({
	id,
	key: id.replace(/#\d+$/, ""),
	text,
	locations: [{ file: "x.ts", line: 1, start: 0, end: 0 }],
});
const ids = new StringIds([
	entry("x.hi", "Hi ${name}."),
	entry("x.state#1", "on"),
	entry("x.state#2", "off"),
	entry("x@word", "${n} rules"),
	entry("y.hi", "Hi ${name}."),
]);

const idsIn = (n: TextNode): string[] =>
	JSON.stringify(n)
		.match(/"id":"[^"]+"/g)
		?.map((s) => s.slice(6, -1)) ?? [];

test("a piece is the string of its entry's key whose text it has", () => {
	const tree: TextNode = {
		k: "entry",
		key: "x.hi",
		node: {
			k: "piece",
			strings: ["Hi ", "."],
			values: [{ k: "str", s: "Bob" }],
		},
	};
	expect(idsIn(ids.identify(tree))).toEqual(["x.hi"]);
});

test("one of an entry's texts is found by its text; a helper of the area by its own", () => {
	const tree: TextNode = {
		k: "entry",
		key: "x.state",
		node: {
			k: "seq",
			nodes: [
				{ k: "str", s: "off" },
				{
					k: "piece",
					strings: ["", " rules"],
					values: [{ k: "str", s: "2" }],
				},
			],
		},
	};
	expect(idsIn(ids.identify(tree))).toEqual(["x.state#2", "x@word"]);
});

test("text outside an entry, or another area's, is no string", () => {
	expect(idsIn(ids.identify({ k: "str", s: "on" }))).toEqual([]);
	const other: TextNode = {
		k: "entry",
		key: "z.state",
		node: { k: "str", s: "on" },
	};
	expect(idsIn(ids.identify(other))).toEqual([]);
});
