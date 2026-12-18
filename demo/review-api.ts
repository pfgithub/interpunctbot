// What the string review's server (demo/review.ts) and page (demo/ui/review/page.ts) send
// each other.

import type { Context, PlacedTree } from "../scripts/strings/contexts.mts";

export type { Context, PlacedTree };

export type ReviewString = {
	/** the catalog entry's key (catalog.mts) */
	key: string;
	/** its code, its lines after the first without the indentation of its place */
	source: string;
	status: "waiting" | "approved";
	/** the code approved for it before it changed */
	was?: string;
	/** what the catalog's comments say about it */
	note?: string;
	/** the owner's note on what to come back to it for, if they flagged it (strings/flags.txt) */
	flag?: string;
	/** the catalog area it's in, to group the list by */
	group: string;
	/**
	 * the part of its key between the area and its name (`rule.which` for
	 * `autodelete.rule.which.all`), to group the area's strings by; "" for none, and for a
	 * function or value beside the catalog
	 */
	section: string;
	/**
	 * its text as it shows, from its first context (as the code is now), or its code's
	 * words where it has none
	 */
	preview: string;
	place: { file: string; line: number };
	/** for a function or value beside a catalog: the entries whose code uses it */
	usedBy?: string[];
	/**
	 * the recorded contexts it is in (indexes into ReviewState.contexts): for a function or
	 * value beside a catalog, those of the entries that use it
	 */
	contexts: number[];
};

export type ReviewState = {
	strings: ReviewString[];
	/**
	 * as recorded (npm run strings:record): the page asks for their trees as the code is
	 * now (RenderRequest)
	 */
	contexts: Context[];
	/** when the tests were recorded (ms), or undefined if they haven't been */
	recordedAt?: number;
};

/** The trees of some contexts, with the code now, and an entry's code as being written. */
export type RenderRequest = {
	contexts: number[];
	edit?: { key: string; source: string };
};
export type RenderResponse = {
	/** for each context asked for, its trees */
	trees: PlacedTree[][];
	/** what couldn't be given again (it shows as recorded), and why */
	problems: string[];
};

/** Flag entry `key` with `note`; a blank note clears its flag. */
export type FlagRequest = { key: string; note: string };

export type SaveRequest = { key: string; source: string; approve: boolean };
/** The entry's key, or why it couldn't be saved. */
export type SaveResponse = { key: string } | { error: string };
