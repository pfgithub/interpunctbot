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
		about: md`A message inter·punct posts again after each new message in its channel, so it's always the last one (at most once every 5 seconds, or the wait you choose).`,
		/**
		 * a channel's message: the channel, ✨ for a design, then the start of it as a quote;
		 * `wait` is the wait between copies when it isn't the usual 5 seconds
		 */
		pin: (
			channel: Text,
			designed: boolean,
			preview: Text,
			wait?: Plain,
		) => {
			const head = designed ? md`**${channel}** ✨` : md`**${channel}**`;
			return wait === undefined
				? md`${head}\n${preview}`
				: md`${head}\n${preview}\n-# Posted again at most once every ${wait}.`;
		},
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
		/** a channel's message (`pin`), then what keeps it from being posted, in sentences */
		notPosted: (pin: Text, problems: Text) =>
			md`${pin}\n⚠️ ${problems} Until then, it isn't posted.`,
		/** the message was saved by someone who can't send messages in its channel */
		setterCantPost: (channel: Text) =>
			md`Whoever saved it last can't send messages in ${channel}, so inter·punct doesn't post it there for them: someone who can has to save it.`,
		/** after saving a message that can't be posted: why, in sentences */
		kept: (problems: Text) =>
			md`${problems}\nSaved as you wrote it, but it isn't posted until that's fixed.`,
		// prettier-ignore
		noText: md`Write the message to keep.`,
		// prettier-ignore
		mentionsRemoved: md`The mentions were taken out: only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.`,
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
		oldIgnored: md`What you typed after \`pinbottom\` wasn't saved: messages pinned at the bottom are set here now.`,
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
		none: "None yet.",
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		pinbottom: typeof en;
	}
}
