// The pinbottom feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, md, plain, pluralsOf } from "../../framework/i18n";
import type { Text } from "../../framework/markup";

const plural = pluralsOf("en");

export const en = defineCatalog({
	/** the /settings page */
	panel: {
		/** under the heading (markdown) */
		// prettier-ignore
		about: md`A message I post again after each new message in its channel, so it's always the last one (at most once every 5 seconds).`,
		/** a channel's message: the channel, ✨ for a design, then the start of it as a quote */
		pin: (channel: Text, designed: boolean, preview: Text) =>
			designed
				? md`**${channel}** ✨\n${preview}`
				: md`**${channel}**\n${preview}`,
		edit: "Edit",
		stop: "Stop",
		// prettier-ignore
		none: md`-# None yet. Rules or a how-to that should never scroll away go well here.`,
		/** the channels past the ones the page has room for */
		more: (channels: readonly Text[]) => {
			const list = channels.reduce((a, b) => md`${a}, ${b}`);
			return md`-# And ${list}: to change one, keep a message there again and it replaces the old one.`;
		},
		add: "Keep a message at the bottom",
		// prettier-ignore
		chooseChannel: md`Choose a channel.`,
		/** why the bot can't post there (a sentence without its full stop) */
		cantPost: (why: Text) => md`${why}.`,
		// prettier-ignore
		noText: md`Write the message to keep.`,
		// prettier-ignore
		mentionsRemoved: md`I took the mentions out: only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.`,
	},
	form: {
		addTitle: "Keep a message at the bottom",
		editTitle: "Edit the message",
		channel: "Channel",
		message: "Message",
		messageDescription:
			"Text, or a design code from the website. Mentions need Mention Everyone.",
	},
	command: {
		description:
			"Keep a message at the bottom of a channel: I post it again after each new message there. Opens the list of them, to add, edit or stop one.",
		extendedDescription:
			"After someone sends a message in the channel, {Interpunct} posts the message again and deletes its previous copy, at most once every 5 seconds. Each channel can have one. The message can be text or a design from the website. It's also in {Command|settings}.",
		args: {
			old: "What older versions took (a channel and a message)",
		},
		// prettier-ignore
		oldIgnored: md`I didn't save what you typed after \`pinbottom\`: messages kept at the bottom are set here now.`,
	},
	/** its part of /settings */
	area: {
		name: "Kept at the bottom",
		about: "A message posted again after each new message, so it's always the last.",
		summary: (n: number) =>
			plural(n, {
				one: plain`In ${n} channel`,
				other: plain`In ${n} channels`,
			}),
		none: "None yet.",
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		pinbottom: typeof en;
	}
}
