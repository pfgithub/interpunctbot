// Finding the bot's strings in the text the demo's page shows (the string review,
// app/strings.ts): a string is found by its pieces between values (`{}`), with the markdown
// taken out. Kept apart from the page so the tests can run it.

import type { StringsState, StringView } from "../socket-messages.ts";

/** A string this short, with no values, is marked only where it is a text of its own. */
const SHORT = 25;

/** Between pieces of text that don't run on (blocks, mentions): never in a string. */
export const GAP = "\uE000";

/** A string's text as the page shows it, in pieces: markdown, mentions and values out. */
export function visiblePieces(text: string): string[] {
	const shown = text
		// a link shows its label; an <url> its url
		.replace(/\[([^\]\n]*)\]\(<?[^)>\s]*>?\)/g, "$1")
		.replace(/<(https?:[^>\s]+)>/g, "$1")
		// mentions, channels, emoji and timestamps show as something else
		.replace(/<(a?:\w+:|[@#][!&]?|t:|\/[\w -]+:)(\d+|\{\})?(:\w)?>/g, GAP)
		.replace(/\\(.)/g, "$1")
		.replace(/\*\*|__|~~|\|\||`/g, "")
		.replace(/(^|\n)(#{1,3} |-# |>>> |> |- |\d+\. )/g, "$1")
		.replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=$|[\s.,:;!?)])/g, "$1$2");
	return shown
		.split(/\uE000|\{\}|\n/)
		.map((p) => p.trim())
		.filter((p) => p.length > 0);
}

export type Index = {
	/**
	 * piece → the strings that have it, longest pieces first, and whether it must be all
	 * of the text it is found in (a short string like "Cancel" or "every message")
	 */
	pieces: [string, string[], boolean][];
	byId: Map<string, StringView>;
};

let index: Index | undefined;
let indexOf: StringsState | undefined;

export function stringIndex(st: StringsState): Index {
	if (index && indexOf === st) return index;
	const pieces = new Map<string, { ids: string[]; whole: boolean }>();
	for (const s of st.strings) {
		// until the rebuild, the page shows the text the bot was built with
		const text = s.shownAs ?? s.text;
		const all = visiblePieces(text);
		for (const p of all) {
			const word = /\p{L}/u.test(p);
			// a short text ("Cancel", or a heading before a line) is marked only where it is
			// all of an element's text: inside a sentence it is likely another string
			const alone = all.length === 1 && !text.includes("{}");
			if (!word || p.length < 2) continue;
			const whole = alone ? p.length < SHORT : p.length < 8;
			const had = pieces.get(p);
			if (had) {
				if (!had.ids.includes(s.id)) had.ids.push(s.id);
				had.whole &&= whole;
			} else pieces.set(p, { ids: [s.id], whole });
		}
	}
	index = {
		pieces: [...pieces.entries()]
			.map(([p, v]): [string, string[], boolean] => [p, v.ids, v.whole])
			.sort((a, b) => b[0].length - a[0].length),
		byId: new Map(st.strings.map((s) => [s.id, s])),
	};
	indexOf = st;
	return index;
}

const WORD = /[\p{L}\p{N}]/u;

/**
 * The non-overlapping places in `text` where a piece is, as whole words, longest first. A
 * short string's piece counts only where it is all of an element's text (`blocks`, as
 * "start:end"), like a button's label, not inside a sentence.
 */
export function findPieces(
	text: string,
	idx: Index,
	blocks: Set<string>,
	/** where one element's text meets the next one's: a word's edge too ("/ticket" + "Set up") */
	edges: Set<number> = new Set(),
): { start: number; end: number; ids: string[] }[] {
	const taken: { start: number; end: number; ids: string[] }[] = [];
	for (const [piece, ids, whole] of idx.pieces) {
		if (piece.length > text.length) continue;
		for (
			let at = text.indexOf(piece);
			at >= 0;
			at = text.indexOf(piece, at + 1)
		) {
			const end = at + piece.length;
			if (whole && !blocks.has(`${at}:${end}`)) continue;
			const before = text[at - 1];
			const after = text[end];
			// a piece that starts or ends in a word must start or end at the word's edge
			if (
				WORD.test(piece[0]!) &&
				before &&
				WORD.test(before) &&
				!edges.has(at)
			)
				continue;
			if (
				WORD.test(piece.at(-1)!) &&
				after &&
				WORD.test(after) &&
				!edges.has(end)
			)
				continue;
			if (taken.some((t) => at < t.end && end > t.start)) continue;
			taken.push({ start: at, end, ids });
		}
	}
	return taken.sort((a, b) => a.start - b.start);
}
