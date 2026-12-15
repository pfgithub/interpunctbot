// The custom commands' replies (markdown, sent as they are).

import type { CustomCommands } from "./storage";

const moreInfo = "\n> More Info: <https://interpunct.info/lists>";

export const listTexts = {
	noPaste: (listName: string): string =>
		`The list ${listName} does not exist.` + moreInfo,
	noQuoteFound: (search: string[]): string =>
		`No results for ${search.join(" ")}.`,
	/** `addCommand`: how to run lists add, as help shows it */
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
	noName: (prefix: string): string =>
		`A list name and pastebin URL is required. For example: \`${prefix}lists add listname pastebin.com/NFuKYjUN\`` +
		moreInfo,
	nameTaken: (
		prefix: string,
		listName: string,
		pastebinUrl: string,
	): string =>
		`Command ${listName} already exists, edit it with \`${prefix}lists edit ${listName} ${pastebinUrl}\` or delete it with \`${prefix}command remove ${listName}\`` +
		moreInfo,
	noListToEdit: (listName: string, pastebinUrl: string): string =>
		`List ${listName} does not exist, add it with \`lists add ${listName} ${pastebinUrl}\`` +
		moreInfo,
	notAPasteLink: (prefix: string, listName: string): string =>
		`A valid pastebin URL is required as the second argument to this command. For example: \`${prefix}lists add ${listName} https://pastebin.com/NFuKYjUN\`.` +
		moreInfo,
	added: (prefix: string, listName: string, pasteId: string): string =>
		`Added list ${listName} with pastebin URL <https://pastebin.com/${pasteId}>\nTry it out with \`${prefix}${listName}\``,
	edited: (prefix: string, listName: string, pasteId: string): string =>
		`Updated list ${listName} with new pastebin URL <https://pastebin.com/${pasteId}>\nTry it out with \`${prefix}${listName}\``,
	noCommandToRemove: (prefix: string, listName: string): string =>
		`There is no list named ${listName}. See a list of lists using \`${prefix}lists list\`.` +
		moreInfo,
	removed: (listName: string): string => `List ${listName} removed.`,
	notInDms:
		"This command cannot be used in PMs!\n> **Support Server**: <https://interpunct.info/support>\n> **About this Error**: <https://interpunct.info/command-cannot-be-used-in-pms>",
};
