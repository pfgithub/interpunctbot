// What the string review's server (demo/review.ts) and page (demo/ui/review/page.ts) send
// each other.

import type { Context } from "../scripts/strings/contexts.mts";

export type { Context };

export type ReviewString = {
	id: string;
	text: string;
	status: "waiting" | "approved";
	/** the closest approved text that's gone from the same file (what this replaced) */
	was?: string;
	/** the feature or folder it's in, to group the list by */
	group: string;
	places: { file: string; line: number; where: string }[];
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
/** The string's id after (a new text has a new id), or why it couldn't be saved. */
export type SaveResponse = { id: string } | { error: string };
