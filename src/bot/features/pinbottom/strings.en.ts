// The pinbottom feature's text in English (plans/framework.md, "Text and locales").

import {
	defineCatalog,
	md,
	plain,
	pluralsOf,
	type Plain,
} from "../../framework/i18n";
import type { Text } from "../../framework/markup";

const plural = pluralsOf("en");

export const en = defineCatalog({
	/** the /settings page */
	panel: {
		/** under the heading (markdown) */
		// prettier-ignore
		about: md`A message inter·punct posts again after each new message in its channel, so it's always the last one. Each card says how long inter·punct waits between posts, and **Edit** changes the wait.`,
		/** a channel's message: the channel, ✨ for a design, the start of it as a quote, and the wait between copies */
		pin: (channel: Text, designed: boolean, preview: Text, wait: Plain) => {
			const head = designed ? md`**${channel}** ✨` : md`**${channel}**`;
			return md`${head}\n${preview}\n-# Posted again at most once every ${wait}.`;
		},
		edit: "Edit",
		stop: "Stop",
		/** "No messages kept at the bottom yet." */
		things: "messages kept at the bottom",
		jump: "Jump to a channel",
		/** above the list after Stop, with Undo */
		stopped: (channel: Text) => md`🗑️ Stopped the message in ${channel}.`,
		undo: "Undo",
		undoTaken: (channel: Text) =>
			md`Couldn't put it back. ${channel} has another message kept at the bottom now.`,
		add: "Keep a message at the bottom",
		/** a channel's message (`pin`), then what keeps it from being posted, in sentences */
		notPosted: (pin: Text, problems: Text) =>
			md`${pin}\n⚠️ ${problems} Until then, it isn't posted.`,
		/** the message was saved by someone who can't send messages in its channel */
		setterCantPost: (channel: Text) =>
			md`Whoever saved it last can't send messages in ${channel}, so inter·punct doesn't post it there for them. Someone who can has to save it.`,
		/** after saving a message that can't be posted: why, in sentences */
		kept: (problems: Text) =>
			md`${problems}\nSaved as you wrote it, but it isn't posted until that's fixed.`,
		// prettier-ignore
		noText: md`Write the message to keep.`,
		// prettier-ignore
		mentionsRemoved: md`The mentions were taken out. Only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.`,
	},
	form: {
		addTitle: "Keep a message at the bottom",
		editTitle: "Edit the message",
		channel: "Channel",
		message: "Message",
		messageDescription:
			"Text, or a design code from the website. Mentions need Mention Everyone.",
		wait: "Wait between posts",
		waitDescription:
			"After posting it again, inter·punct waits this long before the next time.",
	},
	command: {
		description:
			"Keep a message at the bottom of a channel: inter·punct posts it again after each new message there. Opens the list of them, to add, edit or stop one.",
		extendedDescription:
			"After someone sends a message in the channel, {Interpunct} posts the message again and deletes its previous copy, at most once every 5 seconds; the form can make that wait longer, up to an hour, for busy channels. Each channel can have one. The message can be text or a design from the website. It's also in {Command|settings}.",
		// prettier-ignore
		oldIgnored: md`What you typed after \`pinbottom\` wasn't saved. Messages pinned at the bottom are set here now.`,
		/** /msgs pinbottom; `now` is /pinbottom */
		renamed: (now: Text) =>
			md`Messages pinned at the bottom of a channel are set up in ${now}.`,
	},
	/** its part of /settings */
	area: {
		name: "Pinned at the bottom",
		summary: (n: number) =>
			plural(n, {
				one: plain`In ${n} channel`,
				other: plain`In ${n} channels`,
			}),
		/** some channels' messages aren't posted */
		summaryFailing: (n: number, failing: number) =>
			plural(n, {
				one: plain`In ${n} channel · ⚠️ not posted`,
				other: plain`In ${n} channels · ⚠️ ${failing} not posted`,
			}),
		none: "None yet.",
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		pinbottom: typeof en;
	}
}
