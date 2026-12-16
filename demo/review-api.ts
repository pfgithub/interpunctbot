// What the string review's server (demo/review.ts) and page (demo/ui/review/page.ts) send
// each other.

import type { Context } from "../scripts/strings/contexts.mts";

export type { Context };

export type ReviewString = {
	/** the key, with the text's number when its entry has several (catalog.mts) */
	id: string;
	/** the catalog entry's key */
	key: string;
	/** with `${name}` for each value */
	text: string;
	status: "waiting" | "approved";
	/** the text approved for it before it changed */
	was?: string;
	/** what the catalog's comments say about it */
	note?: string;
	/** the catalog area it's in, to group the list by */
	group: string;
	places: { file: string; line: number }[];
	/** its text when the tests were recorded, where it was recorded and has changed since */
	recordedAs?: string;
	/** the marks (sim/string-marks.ts) it has in what was recorded */
	marks: number[];
	/** the recorded contexts it is in (indexes into ReviewState.contexts) */
	contexts: number[];
};

export type ReviewState = {
	strings: ReviewString[];
	contexts: Context[];
	/** each recorded mark's string now (its id), or null if it's gone */
	markStrings: (string | null)[];
	/** when the tests were recorded (ms), or undefined if they haven't been */
	recordedAt?: number;
};

/** A place of a string in the code, with the lines around it. */
export type SourceSnippet = {
	file: string;
	line: number;
	/** the first line's number */
	from: number;
	lines: string[];
};

export type SaveRequest = { id: string; text: string; approve: boolean };
/** The string's id, or why it couldn't be saved. */
export type SaveResponse = { id: string } | { error: string };
