// demo/ui/review/preview.ts: a text's tree rendered with its entries marked, and the marks
// drawn as elements.
import { expect, test } from "vitest";
import {
	bindLoosely,
	liftMarks,
	markedText,
	marksToHtml,
	previewLine,
	withTrees,
} from "../../../demo/ui/review/preview.ts";
import { marked as m, stripMarks } from "../../../demo/ui/review/marks.ts";
import type { TextNode } from "../../../src/bot/framework/text-tree.ts";

const places = ["isNow", "duration", "cancel"];
const placeOf = (key: string) => places.indexOf(key);
const slowmode: TextNode = {
	k: "entry",
	key: "isNow",
	node: {
		k: "piece",
		strings: ["Slowmode for ", " is ", " now."],
		values: [
			{ k: "str", s: "<#123>" },
			{
				k: "entry",
				key: "duration",
				node: {
					k: "piece",
					strings: ["", " minutes"],
					values: [{ k: "str", s: "5" }],
				},
			},
		],
	},
};
const cancel: TextNode = {
	k: "entry",
	key: "cancel",
	node: { k: "str", s: "Cancel" },
};

test("each entry is marked at its place, a value's inside its own", () => {
	expect(markedText(slowmode, placeOf)).toBe(
		m(0, `Slowmode for <#123> is ${m(1, "5 minutes")} now.`),
	);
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
			{ path: ["components", 0, "label"], tree: cancel },
			{ path: ["__proto__", "x"], tree: { k: "str", s: "no" } },
		],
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

test("a made-up example's docs helper calls read roughly as Discord shows them", () => {
	expect(
		bindLoosely(
			"Use {Command|purge {Required|count}} with {Interpunct}: {Emoji|success}. Welcome {Mention}!",
		),
	).toBe("Use `ip!purge <count>` with inter·punct: ✅. Welcome {Mention}!");
});

test("a line of the list of strings: names for mentions, no markdown, one line", () => {
	expect(
		previewLine("## Hi <@1>\n-# in <#2> **now** <t:5:R>", {
			"1": { name: "Alex" },
			"2": { name: "general" },
		}),
	).toBe("Hi @Alex in #general now (a time)");
});
