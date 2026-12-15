// The custom commands' replies (markdown, sent as they are).

import { beforeCommand } from "../../framework/naming";
import type { CustomCommands } from "./storage";

/** A custom command as members type it: the prefix (with a space after a word), then its name. */
export const typedName = (prefix: string, name: string): string =>
	beforeCommand(prefix) + name;

const moreInfo = "\n> More Info: <https://interpunct.info/lists>";

export const listTexts = {
	noPaste: (listName: string): string =>
		`The list ${listName} does not exist.` + moreInfo,
	pasteGone: (listName: string, pasteId: string): string =>
		`I couldn't get the list ${listName} from pastebin: <https://pastebin.com/${pasteId}> was deleted or isn't public.` +
		moreInfo,
	noQuoteFound: (search: string[]): string =>
		`No results for ${search.join(" ")}.`,
	/** `addCommand`: a call to lists add, as the reader types it (callOf) */
	allCommands: (lists: CustomCommands, addCommand: string): string =>
		`**Lists**:\n` +
		(Object.entries(lists)
			.map(([name, c]) =>
				c.type === "quotes"
					? `> ${name}: <https://pastebin.com/${c.pasteId}>`
					: c.type === "panel"
						? `> ${name}: sendpanel ${c.panelName}`
						: `> ${name}: ${
								c.text.substring(0, 25).replace(/\n/g, "") +
								(c.text.length > 25 ? "..." : "")
							}`,
			)
			.join(`\n`) || `> *No lists yet. Create some with ${addCommand}*`),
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
