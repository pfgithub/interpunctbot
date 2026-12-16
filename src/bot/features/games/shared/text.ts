// Markdown the games make without words of their own: boards drawn in emoji and symbols,
// text from a game's data or from outside (goi.json, opentdb.com's questions), and lists
// of mentions in the catalog's words. Words come from the catalog (strings.en.ts).

import {
	escapeNoPings,
	raw,
	userMarkdown,
	type Catalog,
	type Text,
} from "../../../framework";

/** A board, a mark or a number drawn in emoji and symbols (no words), as markdown. */
export function drawn(symbols: string): Text {
	// eslint-disable-next-line local/no-unlocalized-text -- emoji and symbols made by the game's drawing, no words
	return raw(symbols);
}

/**
 * Text from outside the bot (a trivia question, a random word) escaped as the games always
 * escaped it: no markdown, and "everyone" and "here" can't ping.
 */
export function escapedNoPings(text: string): Text {
	return userMarkdown(escapeNoPings(text));
}

/** Mentions as a list in the catalog's words ("a, b, and c"); they ping nobody. */
export function mentionList(t: Catalog, mentions: readonly Text[]): Text {
	return userMarkdown(
		t.framework.format.list(
			mentions.map((m) => m.markdown),
			"and",
		),
	);
}
