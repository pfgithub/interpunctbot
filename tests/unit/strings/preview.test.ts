// demo/ui/review/preview.ts: a recorded payload with a string's text replaced and marked.
import { expect, test } from "vitest";
import {
	MARK_END as E,
	MARK_START as S,
	markHtml,
	replaceString,
	stringPattern,
} from "../../../demo/ui/review/preview.ts";

test("the values sent in a string's {} stay where the new text puts them", () => {
	const sent = {
		content: "Slowmode for <#123> is 5 minutes now.",
		custom_id: "x",
	};
	const { payload, found } = replaceString(
		sent,
		"Slowmode for <#{}> is {} now.",
		"<#{}> has a slowmode of {}.",
	);
	expect(found).toBe(true);
	expect(payload).toEqual({
		content: `${S}<#123> has a slowmode of 5 minutes.${E}`,
		custom_id: "x",
	});
});

test("ids, urls and select values are never changed", () => {
	const { payload, found } = replaceString(
		{ components: [{ custom_id: "Cancel", label: "Cancel" }] },
		"Cancel",
		"Never mind",
	);
	expect(found).toBe(true);
	expect(payload).toEqual({
		components: [{ custom_id: "Cancel", label: `${S}Never mind${E}` }],
	});
});

test("a short string is found only as a line of its own, and long ones as whole words", () => {
	const short = stringPattern("Cancel")!;
	expect("Cancel".match(short)).toHaveLength(1);
	expect("-# **Cancel**".match(short)).toHaveLength(1);
	expect("Cancel the ticket".match(short)).toBeNull();
	const long = stringPattern("Nothing to see here, move along")!;
	expect("Nothing to see here, move alongside".match(long)).toBeNull();
	expect(stringPattern("{} {}")).toBeUndefined();
});

test("markdown escaped where the string is sent is still found", () => {
	expect(
		replaceString("Use \\*\\*bold\\*\\* now", "Use **bold** now", "x")
			.found,
	).toBe(true);
});

test("with another number of {} the recorded text is marked, not replaced", () => {
	expect(replaceString("Hi Bob.", "Hi {}.", "Hello.").payload).toBe(
		`${S}Hi Bob.${E}`,
	);
});

test("marks become <mark> in text only, closed around tags", () => {
	expect(
		markHtml(
			`<button title="${S}Go${E}">a ${S}b <b>c</b> d${E} e</button>`,
		),
	).toBe(
		'<button title="Go">a <mark>b </mark><b><mark>c</mark></b><mark> d</mark> e</button>',
	);
});

test("a short string is found after an emoji or a mention on its line", () => {
	expect(
		replaceString(
			"<@1>, <:error:0> Attach an image.",
			"Attach an image.",
			"Attach a picture.",
		).payload,
	).toBe(`<@1>, <:error:0> ${S}Attach a picture.${E}`);
});

test("a long text sent only up to its first sentence is found by that sentence", () => {
	expect(
		replaceString(
			{ description: "Set a channel's slowmode, up to 6 hours." },
			"Set a channel's slowmode, up to 6 hours. Set it to 0s to turn it off.",
			"Change how often members may write, up to 6 hours. Set 0s for no limit.",
		).payload,
	).toEqual({
		description: `${S}Change how often members may write, up to 6 hours.${E}`,
	});
});

test("help references and escaped punctuation in help pages are found", () => {
	expect(
		replaceString(
			"Remove it with </emoji:1>\\: it\\'s quick.",
			"Remove it with {Command|emoji}: it's quick.",
			"Use {Command|emoji} to remove it.",
		).found,
	).toBe(true);
});
