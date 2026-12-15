// The custom commands' replies (markdown, sent as they are).

import type { CustomCommand, CustomCommands } from "./storage";

/** What a custom command posts, in a line of the list of them. */
function whatItPosts(c: CustomCommand): string {
	switch (c.type) {
		case "quotes":
			return `<https://pastebin.com/${c.pasteId}>`;
		case "panel":
			return `sendpanel ${c.panelName}`;
		case "reply":
			return (
				c.text.substring(0, 25).replace(/\n/g, "") +
				(c.text.length > 25 ? "..." : "")
			);
	}
}

const moreInfo = "\n> More Info: <https://interpunct.info/lists>";

export const listTexts = {
	noPaste: (listName: string): string =>
		`The list ${listName} does not exist.` + moreInfo,
	pasteGone: (listName: string, pasteId: string): string =>
		`I couldn't get the list ${listName} from pastebin: <https://pastebin.com/${pasteId}> was deleted or isn't public.` +
		moreInfo,
	pastebinDown: (listName: string): string =>
		`I couldn't get the list ${listName}: pastebin didn't answer. Try again in a bit.`,
	noQuoteFound: (search: string[]): string =>
		`No results for ${search.join(" ")}.`,
	/** `addCommand`: a call to lists add, as the reader types it (callOf) */
	allCommands: (lists: CustomCommands, addCommand: string): string =>
		`**Custom commands**:\n` +
		(Object.entries(lists)
			.map(([name, c]) => `> ${name}: ${whatItPosts(c)}`)
			.join(`\n`) || `> *None yet. Add a quote list with ${addCommand}*`),
	// the other commands named below (`example`, `edit`, `remove`, `add`, `list`) are calls
	// as the reader types them (callOf); `typed` is the list itself as a member types it
	noName: (example: string): string =>
		`A list name and pastebin URL is required. For example: ${example}` +
		moreInfo,
	nameTaken: (
		listName: string,
		calls: { edit: string; remove: string },
	): string =>
		`Command ${listName} already exists, edit it with ${calls.edit} or delete it with ${calls.remove}` +
		moreInfo,
	noListToEdit: (listName: string, add: string): string =>
		`List ${listName} does not exist, add it with ${add}` + moreInfo,
	notAPasteLink: (example: string): string =>
		`A valid pastebin URL is required as the second argument to this command. For example: ${example}.` +
		moreInfo,
	added: (listName: string, pastebinId: string, typed: string): string =>
		`Added list ${listName} with pastebin URL <https://pastebin.com/${pastebinId}>\nTry it out with ${typed}`,
	edited: (listName: string, pastebinId: string, typed: string): string =>
		`Updated list ${listName} with new pastebin URL <https://pastebin.com/${pastebinId}>\nTry it out with ${typed}`,
	noCommandToRemove: (listName: string, list: string): string =>
		`There is no list named ${listName}. See a list of lists using ${list}.` +
		moreInfo,
	removed: (listName: string): string => `List ${listName} removed.`,
};
