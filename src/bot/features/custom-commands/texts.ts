// The custom commands' replies (markdown, sent as they are).

import type { CustomCommands } from "./storage";

const moreInfo = "\n> More Info: <https://interpunct.info/lists>";

export const listTexts = {
	listExistsButNotReally: (listName: string): string =>
		`The list ${listName} does not exist.` + moreInfo,
	nothingFoundForSearch: (search: string[]): string =>
		`No results for ${search.join(" ")}.`,
	/** `addCommand`: a call to lists add, as the reader types it (callOf) */
	listLists: (lists: CustomCommands, addCommand: string): string =>
		`**Lists**:\n` +
		(Object.entries(lists)
			.map(([name, c]) =>
				c.type === "list"
					? `> ${name}: <https://pastebin.com/${c.pastebin}>`
					: c.type === "sendpanel"
						? `> ${name}: sendpanel ${c.guild_command_name}`
						: `> ${name}: ${
								c.text.substring(0, 25).replace(/\n/g, "") +
								(c.text.length > 25 ? "..." : "")
							}`,
			)
			.join(`\n`) || `> *No lists yet. Create some with ${addCommand}*`),
	// the other commands named below (`example`, `edit`, `remove`, `add`, `list`) are calls
	// as the reader types them (callOf); `typed` is the list itself as a member types it
	noListNameProvided: (example: string): string =>
		`A list name and pastebin URL is required. For example: ${example}` +
		moreInfo,
	listAlreadyExists: (
		listName: string,
		calls: { edit: string; remove: string },
	): string =>
		`Command ${listName} already exists, edit it with ${calls.edit} or delete it with ${calls.remove}` +
		moreInfo,
	listDoesNotExist: (listName: string, add: string): string =>
		`List ${listName} does not exist, add it with ${add}` + moreInfo,
	invalidPastebinUrl: (example: string): string =>
		`A valid pastebin URL is required as the second argument to this command. For example: ${example}.` +
		moreInfo,
	addSuccessful: (
		listName: string,
		pastebinId: string,
		typed: string,
	): string =>
		`Added list ${listName} with pastebin URL <https://pastebin.com/${pastebinId}>\nTry it out with ${typed}`,
	editSuccessful: (
		listName: string,
		pastebinId: string,
		typed: string,
	): string =>
		`Updated list ${listName} with new pastebin URL <https://pastebin.com/${pastebinId}>\nTry it out with ${typed}`,
	removeListThatDoesNotExist: (listName: string, list: string): string =>
		`There is no list named ${listName}. See a list of lists using ${list}.` +
		moreInfo,
	removeListSuccessful: (listName: string): string =>
		`List ${listName} removed.`,
	cannotBeUsedInPms:
		"This command cannot be used in PMs!\n> **Support Server**: <https://interpunct.info/support>\n> **About this Error**: <https://interpunct.info/command-cannot-be-used-in-pms>",
};
