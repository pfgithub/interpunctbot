// demo/ui/review/marks.ts: the marks the review page puts around each string it draws.
import { expect, test } from "vitest";
import {
	END,
	START,
	marked,
	readPlace,
	stripMarks,
} from "../../../demo/ui/review/marks.ts";

test("a mark reads back as its string's place", () => {
	const text = marked(12, "every message");
	expect(text.startsWith(START) && text.endsWith(END)).toBe(true);
	expect(readPlace(text, 1)).toEqual({
		place: 12,
		next: text.indexOf("every"),
	});
	expect(readPlace("x", 0)).toBeUndefined();
});

test("marks come out", () => {
	expect(stripMarks(marked(1, `Deletes ${marked(3, "all")} after 5s.`))).toBe(
		"Deletes all after 5s.",
	);
});
