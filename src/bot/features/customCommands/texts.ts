// The custom commands' replies (markdown, sent as they are).

import type { CustomCommands } from "./storage";

const moreInfo = "\n> More Info: <https://interpunct.info/lists>";

export const listTexts = {
	listExistsButNotReally: (listName: string): string =>
		`The list ${listName} does not exist.` + moreInfo,
	nothingFoundForSearch: (search: string[]): string =>
		`No results for ${search.join(" ")}.`,
	/** `addCommand`: how to run lists add, as help shows it */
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
	noListNameProvided: (prefix: string): string =>
		`A list name and pastebin URL is required. For example: \`${prefix}lists add listname pastebin.com/NFuKYjUN\`` +
		moreInfo,
	listAlreadyExists: (
		prefix: string,
		listName: string,
		pastebinUrl: string,
	): string =>
		`Command ${listName} already exists, edit it with \`${prefix}lists edit ${listName} ${pastebinUrl}\` or delete it with \`${prefix}command remove ${listName}\`` +
		moreInfo,
	listDoesNotExist: (listName: string, pastebinUrl: string): string =>
		`List ${listName} does not exist, add it with \`lists add ${listName} ${pastebinUrl}\`` +
		moreInfo,
	invalidPastebinUrl: (prefix: string, listName: string): string =>
		`A valid pastebin URL is required as the second argument to this command. For example: \`${prefix}lists add ${listName} https://pastebin.com/NFuKYjUN\`.` +
		moreInfo,
	addSuccessful: (
		prefix: string,
		listName: string,
		pastebinId: string,
	): string =>
		`Added list ${listName} with pastebin URL <https://pastebin.com/${pastebinId}>\nTry it out with \`${prefix}${listName}\``,
	editSuccessful: (
		prefix: string,
		listName: string,
		pastebinId: string,
	): string =>
		`Updated list ${listName} with new pastebin URL <https://pastebin.com/${pastebinId}>\nTry it out with \`${prefix}${listName}\``,
	removeListThatDoesNotExist: (prefix: string, listName: string): string =>
		`There is no list named ${listName}. See a list of lists using \`${prefix}lists list\`.` +
		moreInfo,
	removeListSuccessful: (listName: string): string =>
		`List ${listName} removed.`,
	cannotBeUsedInPms:
		"This command cannot be used in PMs!\n> **Support Server**: <https://interpunct.info/support>\n> **About this Error**: <https://interpunct.info/command-cannot-be-used-in-pms>",
};
