// The msgtools feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, md, plain, type Plain } from "../../framework/i18n";
import { Text } from "../../framework/markup";

/** "a", "a and b", "a, b, and c" (format.list's way), for markdown; at least one */
function andList(items: readonly Text[]): Text {
	return items.reduce((list, item, i) => {
		if (items.length === 2) return md`${list} and ${item}`;
		return i === items.length - 1
			? md`${list}, and ${item}`
			: md`${list}, ${item}`;
	});
}

export const en = defineCatalog({
	/** the message menu's actions (Apps → interpunct) */
	actions: { edit: "Edit", source: "View source" },
	/** what the old commands answer after "has a new home." */
	moved: {
		/** `editmsg`, `updatemsg` */
		// prettier-ignore
		edit: md`To edit a message inter·punct sent, right-click it (on a phone, hold it), then **Apps** → **interpunct** → **Edit**.`,
		/** `viewmsgsource` */
		// prettier-ignore
		source: md`To see a message's text with its formatting, right-click it (on a phone, hold it), then **Apps** → **interpunct** → **View source**.`,
	},
	/** Edit (edit.ts) */
	edit: {
		notMine: (author: Text) =>
			md`That message was sent by ${author}, but inter·punct can only edit its own messages.`,
		needPermission: (channel: Text) =>
			md`You need permission to Manage Messages in ${channel} in order to edit inter·punct's message.`,
		gone: "That message isn't there any more.",
		tooManyParts:
			"That design and inter·punct's buttons on the message are too many parts for one message. Make the design smaller.",
		tooLong: (max: number, length: number) =>
			plain`A message can be at most ${max} characters (that's ${length}).`,
		// prettier-ignore
		edited: md`Edited!`,
		/** `problem` is why the posted message isn't a design */
		notADesign: (problem: Plain) =>
			md`That message can't be opened as a design: ${problem}`,
		tooLongForEditor: (length: number, max: number) =>
			plain`That message has ${length} characters, more than the editor holds (${max}).`,
		title: "Edit message",
	},
	/** View source (source.ts) */
	source: {
		needPermission: (channel: Text) =>
			md`You need View Channel and Read Message History in ${channel} to view the message source.`,
		/** the label of the link to the design in the editor */
		openInEditor: "open it in the editor",
		/** above a fancy message's design code; `open` is the editor link */
		design: (link: string, open: Text) =>
			md`${new Text(link)} is a design: ${open}, or copy its design code:`,
		noText: (link: string) =>
			md`${new Text(link)} has no text: only embeds or files.`,
		/** above the text */
		text: (link: string) =>
			md`The text of ${new Text(link)}, with its formatting:`,
	},
	/** the Send form (write.ts) */
	send: {
		title: "Send a message",
		channels: "Channels",
		channelsAbout: "inter·punct posts it in each one.",
		message: "Message",
		messageAbout: "Text, or a design code from the website.",
		/** a sentence without its full stop */
		needPermission: (channel: Text) =>
			md`You need **Manage Messages** in ${channel} to have inter·punct post there`,
		/** a reason (a sentence without its full stop) as a sentence */
		refused: (why: Text) => md`${why}.`,
		couldNotPost: (channel: Text) =>
			md`Couldn't post in ${channel}: check that inter·punct can View Channel and Send Messages there.`,
		sentIn: (channels: readonly Text[]) =>
			md`Sent in ${andList(channels)}.`,
		/** the link button to the message posted or edited */
		goTo: "Go to message",
		/** a link button to the message posted in a channel, with others */
		goToChannel: (channel: Plain) => plain`#${channel}`,
		empty: "The message is empty.",
		tooLong: (max: number, length: number) =>
			plain`A message can have at most ${max} characters (that's ${length}).`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		msgtools: typeof en;
	}
}
