// The custom commands' replies (markdown, sent as they are).

import { truncate } from "../../../lib/text";
import type { CustomCommand, CustomCommands } from "./storage";

/** What a custom command posts, in a line of the list of them. */
function whatItPosts(c: CustomCommand): string {
	switch (c.type) {
		case "quotes":
			return `<https://pastebin.com/${c.pasteId}>`;
		case "panel":
			return `the panel ${c.panelName}`;
		case "reply":
			return truncate(c.text.replace(/\n/g, " "), 26);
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
	/** `addCommand`: a call to lists add, as the reader types it (callOf) */
	allCommands: (lists: CustomCommands, addCommand: string): string =>
		`**Custom commands**\n` +
		(Object.entries(lists)
			.map(([name, c]) => `> ${name}: ${whatItPosts(c)}`)
			.join(`\n`) || `> *None yet. Add a quote list with ${addCommand}*`),
	// the other commands named below (`example`, `edit`, `remove`, `add`, `list`) are calls
	// as the reader types them (callOf); `typed` is the list itself as a member types it
	noName: (example: string): string =>
		`Give a list name and a pastebin link, like ${example}.` + moreInfo,
	nameTaken: (
		listName: string,
		calls: { edit: string; remove: string },
	): string =>
		`A command named ${listName} already exists. Change it with ${calls.edit} or remove it with ${calls.remove}.` +
		moreInfo,
	noListToEdit: (listName: string, add: string): string =>
		`There's no list named ${listName}. Add it with ${add}.` + moreInfo,
	notAPasteLink: (example: string): string =>
		`Give a pastebin link after the list name, like ${example}.` + moreInfo,
	added: (listName: string, pastebinId: string, typed: string): string =>
		`Added the list ${listName} with <https://pastebin.com/${pastebinId}>.\nTry it with ${typed}.`,
	edited: (listName: string, pastebinId: string, typed: string): string =>
		`Changed the list ${listName} to <https://pastebin.com/${pastebinId}>.\nTry it with ${typed}.`,
	noCommandToRemove: (listName: string, list: string): string =>
		`There's no list named ${listName}. See the lists with ${list}.` +
		moreInfo,
	removed: (listName: string): string => `Removed the list ${listName}.`,
};
