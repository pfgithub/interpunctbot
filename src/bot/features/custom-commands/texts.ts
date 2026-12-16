// The custom commands' replies (markdown, sent as they are).

import { truncate } from "../../../lib/text";
import { inlineCode } from "../../framework";
import type { CustomCommand, CustomCommands } from "./storage";

/** What a custom command posts, in a line of the list of them. */
function whatItPosts(c: CustomCommand): string {
	switch (c.type) {
		case "quotes":
			return `a random quote from <https://pastebin.com/${c.pasteId}>`;
		case "panel":
			return `the role buttons saved as ${inlineCode(c.panelName)}`;
		case "reply":
			return truncate(c.text.replace(/\n/g, " "), 40);
	}
}

const moreInfo = "\n> More Info: <https://interpunct.info/lists>";

export const listTexts = {
	noPaste: (listName: string): string =>
		`There's no list named ${listName}.` + moreInfo,
	pasteGone: (listName: string, pasteId: string): string =>
		`I couldn't get the list ${listName} from pastebin: <https://pastebin.com/${pasteId}> was deleted or isn't public.` +
		moreInfo,
	pastebinDown: (listName: string): string =>
		`I couldn't get the list ${listName}: pastebin didn't answer. Try again in a bit.`,
	noQuoteFound: (search: string[]): string =>
		`No results for ${search.join(" ")}.`,
	/**
	 * Every custom command, a line each: how it's typed (`typed`) and what it posts.
	 * `panel`: /command as the reader types it.
	 */
	allCommands: (
		all: CustomCommands,
		typed: (name: string) => string,
		panel: string,
	): string =>
		`**This server's custom commands**\n` +
		(Object.entries(all)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([name, c]) => `- ${typed(name)}: ${whatItPosts(c)}`)
			.join(`\n`) || `-# None yet.`) +
		`\n-# They're added and changed in ${panel}.`,
};
