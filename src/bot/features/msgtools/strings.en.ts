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
	/** what the old commands answer after "has a new home." */
	moved: {
		/** `editmsg`, `updatemsg` */
		// prettier-ignore
		edit: md`To edit a message inter·punct sent, right-click it (on a phone, hold it), then **Apps** → **Edit message**.`,
		/** `viewmsgsource` */
		// prettier-ignore
		source: md`To see a message's text with its formatting, right-click it (on a phone, hold it), then **Apps** → **View source**.`,
	},
	/** Edit (edit.ts) */
	edit: {
		notMine: (author: Text) =>
			md`That message was sent by ${author}, but inter·punct can only edit its own messages.`,
		/** what a denial in a channel says the member tried */
		// prettier-ignore
		editThere: md`edit inter·punct's messages there`,
		gone: "That message isn't there anymore.",
		tooManyParts:
			"That design and inter·punct's buttons on the message are too many parts for one message. Make the design smaller.",
		tooLong: (max: number, length: number) =>
			plain`A message can have at most ${max} characters. This one has ${length}.`,
		// prettier-ignore
		edited: md`Message edited.`,
		/** `problem` is why the posted message isn't a design */
		notADesign: (problem: Plain) =>
			md`That message can't be opened as a design: ${problem}`,
		tooLongForEditor: (length: number, max: number) =>
			plain`That message has ${length} characters, more than the editor holds (${max}).`,
		title: "Edit message",
	},
	/** View source (source.ts) */
	source: {
		needPermissions: (channel: Text) =>
			md`You need the **View Channel** and **Read Message History** permissions in ${channel} to view the source of its messages.`,
		/** the link button to the design in the editor */
		openInEditor: "Open in editor",
		/** above a fancy message's design code */
		// prettier-ignore
		design: md`This message is a design. Copy its design code, or open it in the editor.`,
		// prettier-ignore
		noText: md`This message has no text, only embeds or files.`,
		/** above the text */
		// prettier-ignore
		text: md`The message's text, with its formatting, to copy.`,
	},
	/** the Send form (write.ts) */
	send: {
		title: "Send a message",
		channels: "Channels",
		channelsAbout: "inter·punct posts it in each one.",
		message: "Message",
		messageAbout: "Text, or a design code from the website.",
		/** what a denial in a channel says the member tried */
		// prettier-ignore
		postThere: md`have inter·punct post there`,
		/** a reason (a sentence without its full stop) as a sentence */
		refused: (why: Text) => md`${why}.`,
		couldNotPost: (channel: Text) =>
			md`Couldn't post in ${channel}. Check that inter·punct can View Channel and Send Messages there.`,
		sentIn: (channels: readonly Text[]) =>
			md`Sent in ${andList(channels)}.`,
		/** some channels refused it, listed under it; `icon` is the warning emoji */
		sentInBut: (icon: Text, channels: readonly Text[]) =>
			md`${icon} Sent in ${andList(channels)}, but not everywhere.`,
		/** every channel refused it, listed under it; `icon` is the error emoji */
		sentNowhere: (icon: Text) => md`${icon} The message wasn't sent.`,
		/** the form again, with the message and the channels that refused it */
		keepEditing: "Keep editing",
		// prettier-ignore
		keepEditingAbout: md`**Keep editing** opens the form again, with the channels that refused the message.`,
		/** the link button to the message posted or edited */
		goTo: "Go to message",
		/** a link button to the message posted in a channel, with others */
		goToChannel: (channel: Plain) => plain`#${channel}`,
		empty: "The message is empty.",
		tooLong: (max: number, length: number) =>
			plain`A message can have at most ${max} characters. This one has ${length}.`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		msgtools: typeof en;
	}
}
