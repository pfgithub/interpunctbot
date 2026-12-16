// demo/ui/review/preview.ts: a recorded payload with one marked string rewritten, and the
// marks drawn as elements.
import { expect, test } from "vitest";
import {
	liftMarks,
	marksToHtml,
	replaceString,
} from "../../../demo/ui/review/preview.ts";
import { marked as m, stripMarks } from "../../../sim/string-marks.ts";

test("the values sent in a string's {} stay where the new text puts them", () => {
	const sent = {
		content: m(1, `Slowmode for <#123> is ${m(2, "5 minutes")} now.`),
		custom_id: "x",
	};
	const { payload, found } = replaceString(
		sent,
		new Set([1]),
		"Slowmode for <#{}> is {} now.",
		"<#{}> has a slowmode of {}.",
	);
	expect(found).toBe(true);
	expect(payload.content).toBe(
		m(1, `<#123> has a slowmode of ${m(2, "5 minutes")}.`),
	);
	expect(payload.custom_id).toBe("x");
});

test("a string inside another's value is rewritten there", () => {
	const { payload } = replaceString(
		m(1, `Rule: ${m(2, "every message")}.`),
		new Set([2]),
		"every message",
		"all messages",
	);
	expect(stripMarks(payload)).toBe("Rule: all messages.");
});

test("a sent text that doesn't fit the string (changed by the code) is left as sent", () => {
	expect(
		stripMarks(
			replaceString(m(1, "SLOWMODE"), new Set([1]), "Slowmode", "Slow")
				.payload,
		),
	).toBe("SLOWMODE");
	expect(
		stripMarks(
			replaceString(m(1, "Hi Bob."), new Set([1]), "Hi {}.", "Hello.")
				.payload,
		),
	).toBe("Hi Bob.");
});

test("help references and escaped punctuation in help pages still fit", () => {
	expect(
		stripMarks(
			replaceString(
				m(1, "Remove it with </emoji:1>\\: it\\'s quick."),
				new Set([1]),
				"Remove it with {Command|emoji}: it's quick.",
				"It's quick.",
			).payload,
		),
	).toBe("It's quick.");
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
