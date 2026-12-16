// demo/ui/review/preview.ts: a recorded text's tree rendered again with one string written
// otherwise, its strings marked, and the marks drawn as elements.
import { expect, test } from "vitest";
import {
	editOptions,
	liftMarks,
	markedText,
	marksToHtml,
	splitSlots,
	withTrees,
} from "../../../demo/ui/review/preview.ts";
import { marked as m, stripMarks } from "../../../demo/ui/review/marks.ts";
import type { TextNode } from "../../../src/bot/framework/text-tree.ts";

const places = ["isNow", "duration", "cancel"];
const placeOf = (id: string) => places.indexOf(id);
const slowmode: TextNode = {
	k: "entry",
	key: "isNow",
	node: {
		k: "piece",
		id: "isNow",
		strings: ["Slowmode for ", " is ", " now."],
		values: [
			{ k: "str", s: "<#123>" },
			{
				k: "piece",
				id: "duration",
				strings: ["", " minutes"],
				values: [{ k: "str", s: "5" }],
			},
		],
	},
};

test("each string is marked at its place, a value's inside its own", () => {
	expect(markedText(slowmode, {}, placeOf)).toBe(
		m(0, `Slowmode for <#123> is ${m(1, "5 minutes")} now.`),
	);
});

test("the values sent stay where the new text names them", () => {
	const o = editOptions({
		id: "isNow",
		recorded: "Slowmode for ${channel} is ${duration} now.",
		text: "A slowmode of ${duration} is on in ${channel}.",
	});
	expect(stripMarks(markedText(slowmode, o, placeOf))).toBe(
		"A slowmode of 5 minutes is on in <#123>.",
	);
});

test("a string inside another's value is written there", () => {
	const o = editOptions({
		id: "duration",
		recorded: "${n} minutes",
		text: "${n} min",
	});
	expect(stripMarks(markedText(slowmode, o, placeOf))).toBe(
		"Slowmode for <#123> is 5 min now.",
	);
});

test("a text without the same values, or unchanged, renders as recorded", () => {
	const recorded = "Slowmode for <#123> is 5 minutes now.";
	for (const text of [
		"Slowmode is ${duration}.",
		"Slowmode for ${channel} is ${duration} now.",
	])
		expect(
			stripMarks(
				markedText(
					slowmode,
					editOptions({
						id: "isNow",
						recorded: "Slowmode for ${channel} is ${duration} now.",
						text,
					}),
					placeOf,
				),
			),
		).toBe(recorded);
});

test("a string with no values is written as typed", () => {
	const o = editOptions({ id: "cancel", recorded: "Cancel", text: "Stop" });
	expect(
		markedText({ k: "str", s: "Cancel", id: "cancel" }, o, placeOf),
	).toBe(m(2, "Stop"));
});

test("withTrees renders the text at each tree's path, and leaves the rest", () => {
	const payload = {
		content: "Slowmode for <#123> is 5 minutes now.",
		components: [{ label: "Cancel", custom_id: "x" }],
	};
	const out = withTrees(
		payload,
		[
			{ path: ["content"], tree: slowmode },
			{
				path: ["components", 0, "label"],
				tree: { k: "str", s: "Cancel", id: "cancel" },
			},
			{ path: ["__proto__", "x"], tree: { k: "str", s: "no" } },
		],
		{},
		placeOf,
	);
	expect(out.components[0]).toEqual({
		label: m(2, "Cancel"),
		custom_id: "x",
	});
	expect(stripMarks(out.content)).toBe(payload.content);
	expect(payload.components[0]!.label).toBe("Cancel");
});

test("marks at a line's start move after its markdown", () => {
	const text = `${m(1, "## Title")}\n${m(2, "- item")}`;
	const lifted = liftMarks(text);
	expect(lifted.startsWith("## ")).toBe(true);
	expect(stripMarks(lifted)).toBe("## Title\n- item");
	expect(lifted.split("\n")[1]!.startsWith("- ")).toBe(true);
});

test("marks become spans in text only, closed and opened again around tags", () => {
	const html = `<button title="${m(1, "Go")}">a ${m(2, "b <b>c</b> d")} e</button>`;
	expect(marksToHtml(html, new Set([2]))).toBe(
		'<button title="Go">a <span class="str current" data-place="2">b </span><b><span class="str current" data-place="2">c</span></b><span class="str current" data-place="2"> d</span> e</button>',
	);
});

test("a text's values are read by name, in any order, each once", () => {
	expect(splitSlots("${b} and ${a}, ${a}", ["a", "b", "a"])).toEqual({
		pieces: ["", " and ", ", ", ""],
		order: [1, 0, 2],
	});
	expect(splitSlots("${s.who} ${s}", ["s", "s.who"]).order).toEqual([1, 0]);
	expect(() => splitSlots("${c}", ["a"])).toThrow(/\$\{c\} isn't one/);
	expect(() => splitSlots("x", ["a"])).toThrow(/\$\{a\} is missing/);
});
