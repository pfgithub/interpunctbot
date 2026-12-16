// sim/string-marks.ts: the marks around the bot's strings in the recording build.
import { expect, test } from "vitest";
import {
	closeMarks,
	marked,
	readMarks,
	stripMarks,
} from "../../../sim/string-marks.ts";

test("marks read back as each string's place and where its text is", () => {
	const text = marked(12, `Deletes ${marked(3, "every message")} after 5s.`);
	expect(readMarks(text)).toEqual({
		text: "Deletes every message after 5s.",
		spans: [
			{ place: 12, start: 0, end: 31 },
			{ place: 3, start: 8, end: 21 },
		],
		broken: 0,
	});
});

test("a string cut off by the code runs to the end, and is counted", () => {
	const cut = marked(7, "A long description. More.").slice(0, -7);
	expect(readMarks(cut)).toMatchObject({
		spans: [{ place: 7, start: 0 }],
		broken: 1,
	});
});

test("marks come out of everything the tests see, deeply", () => {
	expect(
		stripMarks({
			content: marked(1, "Hi"),
			embeds: [{ title: marked(22, "T") }],
			n: 3,
		}),
	).toEqual({ content: "Hi", embeds: [{ title: "T" }], n: 3 });
	const plain = { a: "b" };
	expect(stripMarks(plain)).toBe(plain);
});

test("a string cut off is closed at the end of its text", () => {
	const cut = marked(7, "First sentence. Second.").slice(0, -9);
	expect(readMarks(closeMarks(cut))).toMatchObject({ broken: 0 });
	expect(closeMarks(marked(1, "whole"))).toBe(marked(1, "whole"));
});
