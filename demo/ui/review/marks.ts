// Marks around the strings in a text the review page draws (preview.ts): START, the string's
// place (its number on the page, as DIGITS), SEP, its text, END. They are characters, so
// they go through the drawing of a message's markdown as its text does, and marksToHtml
// makes each marked string an element. Imports nothing: the page loads it as it is.

export const START = "";
export const SEP = "";
export const END = "";
/** 0–9 */
const DIGIT0 = 0xe020;

/** What starts a mark of the string at `place`: START, its digits, SEP. */
export function openMark(place: number): string {
	return (
		START +
		[...String(place)]
			.map((d) => String.fromCharCode(DIGIT0 + Number(d)))
			.join("") +
		SEP
	);
}

/** `text` marked as the string at `place`. */
export function marked(place: number, text: string): string {
	return openMark(place) + text + END;
}

/** The place a START's digits name, from just after the START. */
export function readPlace(
	text: string,
	at: number,
): { place: number; next: number } | undefined {
	let n = "";
	let i = at;
	for (; i < text.length; i++) {
		const c = text.charCodeAt(i);
		if (c >= DIGIT0 && c <= DIGIT0 + 9) n += String(c - DIGIT0);
		else break;
	}
	if (!n || text[i] !== SEP) return undefined;
	return { place: Number(n), next: i + 1 };
}

/** `text` without its marks. */
export function stripMarks(text: string): string {
	return text.replace(/[--]/g, "");
}
