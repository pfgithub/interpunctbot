// The autoban feature's text in English (plans/framework.md, "Text and locales").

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
	/** the guide, /help/autoban (docs text) */
	guide: {
		title: "Autoban",
		summary:
			"Ban members whose names contain certain words, when they join",
		short: `## Autoban
When someone joins, {Interpunct} checks their name (their server nickname or display name, else their username). If it contains one of the autoban words (upper or lower case doesn't matter), {Interpunct} bans them.

{Interpunct} needs the Ban Members permission, and its highest role must be above the member's roles. The list says when {Interpunct} doesn't have the permission.

Choose a channel on the {Command|autoban} page, like a channel for moderators, and {Interpunct} says there who it banned and which word matched, with an **Unban** button. It also says there when it couldn't ban someone, and why, with a **Ban** button.

{Emoji|warning} A short word matches many names: "bot" also bans "Abbott".

{CmdSummary|autoban}`,
	},
	/** what the old `autoban add`, `list` and `clear` say */
	removed: {
		// prettier-ignore
		what: md`Autoban words are`,
		// prettier-ignore
		after: md` lists them, adds some and removes some.`,
	},
	/** the notice in the autoban channel, and its Unban */
	join: {
		/** the member: their name in bold, then a mention */
		who: (name: string, user: Text) => md`**${name}** (${user})`,
		/** a word that matched, quoted */
		quoted: (word: string) => md`“${word}”`,
		/** why the bot couldn't ban them */
		notAbove: "inter·punct's highest role isn't above theirs",
		// prettier-ignore
		noBanMembers: md`inter·punct doesn't have **Ban Members**`,
		refused: "Discord refused",
		/** the ban's audit log reason */
		banReason: (words: readonly string[]) =>
			plain`Name contains disallowed words: ${words.join(", ")}`,
		banned: (who: Text, words: Text) =>
			md`🚫 Banned ${who} when they joined. Their name has ${words}.`,
		/** an old notice whose words aren't known any more */
		bannedName: (who: Text) => md`🚫 Banned ${who} when they joined.`,
		/** after Ban on the card */
		bannedLater: (who: Text, words: Text) =>
			md`🚫 Banned ${who}. Their name has ${words}.`,
		bannedLaterName: (who: Text) => md`🚫 Banned ${who}.`,
		couldNotBan: (who: Text, words: Text, why: Text | Plain | string) =>
			md`⚠️ ${who} joined with ${words} in their name, but inter·punct couldn't ban them. ${why}.`,
		couldNotBanName: (who: Text, why: Text | Plain | string) =>
			md`⚠️ ${who} joined, but inter·punct couldn't ban them. ${why}.`,
		/** under the notice: when the account was made, `seconds` since 1970, and their ID */
		accountAge: (seconds: number, id: string) =>
			md`-# Account created <t:${seconds}:R> · ID ${id}`,
		/** the avatar's alt text */
		avatar: "Their avatar",
		unban: "Unban",
		/** on a card whose ban failed */
		ban: "Ban",
		/** after Unban */
		banAgain: "Ban again",
		/** the unban's audit log reason, before "by <name>" */
		unbanned: "Unbanned",
		/** a ban from the card's button: the audit log reason, before "by <name>" */
		bannedAudit: "Autoban word in their name",
		unbanFailed: "Couldn't unban them. They may be unbanned already.",
		banFailed:
			"Couldn't ban them. inter·punct's highest role may not be above theirs, or they may be banned already.",
		/** under the card after Unban, `at` in seconds since 1970 */
		unbannedBy: (by: Text, at: number) =>
			md`-# Unbanned by ${by} <t:${at}:R>. They can join again with an invite.`,
		/** under the card after Ban, `at` in seconds since 1970 */
		bannedBy: (by: Text, at: number) => md`-# Banned by ${by} <t:${at}:R>`,
		/** the ⋯ menu: one per word that matched */
		removeWord: (word: string) => plain`Remove “${word}” from autoban`,
		settings: "Autoban settings",
		/** after Remove, with Undo */
		wordRemoved: (word: string) =>
			md`🗑️ Removed “${word}” from the autoban words.`,
		/** after Undo */
		wordBack: (word: string) => md`“${word}” is an autoban word again.`,
		notListed: (word: string) => md`“${word}” isn't an autoban word now.`,
	},
	panel: {
		/** under the heading (markdown) */
		// prettier-ignore
		about: md`inter·punct bans anyone who joins with one of these words in their name. Upper or lower case doesn't matter, and a word matches anywhere in the name. inter·punct's role must be above theirs.`,
		// prettier-ignore
		cantBan: md`⚠️ inter·punct doesn't have **Ban Members**, so it can't ban anyone yet. A server admin can give it to inter·punct's role in Server Settings → Roles.`,
		/** the list: "**3 words:** `a` · `b` · and 1 more" (each word in code style) */
		list: (count: number, words: readonly Text[], others: number) => {
			const shown =
				others > 0 ? [...words, md`and ${others} more`] : words;
			const joined = shown.reduce((a, b) => md`${a} · ${b}`);
			return md`**${count} ${plural(count, { one: "word", other: "words" })}:** ${joined}`;
		},
		// prettier-ignore
		empty: md`-# No words yet, so autoban is off. Words people put in spam accounts' names, like an invite link, go well here.`,
		remove: "Remove words",
		/** above the list after Remove words, with Undo */
		removed: (words: Text) => md`🗑️ Removed ${words}.`,
		undo: "Undo",
		/** the page row's label */
		pageLabel: (from: number, to: number, of: number) =>
			plain`Words ${from}–${to} of ${of}`,
		add: "Add words",
		channel: (channel: Text) =>
			md`When inter·punct bans someone, it says so in ${channel}, with **Unban**.`,
		// prettier-ignore
		noChannel: md`-# Bans aren't announced anywhere yet. Choose a channel, like a channel for moderators, and inter·punct says who it banned there, with **Unban**.`,
		channelPlaceholder: "Channel where bans are announced",
	},
	/** what Add words did, above the list until the next press */
	added: {
		/** the words added, as a list in code style */
		added: (words: Text) => md`Added ${words}.`,
		/** typed words that were on the list already */
		already: (words: Text) => md`Already listed: ${words}.`,
		/** both lines */
		both: (added: Text, already: Text) => md`${added}\n${already}`,
	},
	form: {
		title: "Add autoban words",
		label: "Words, one per line",
		description:
			"A member with any of them in their name is banned when they join.",
		placeholder: "discord.gg\nfree nitro",
	},
	command: {
		description:
			"Ban members who join with certain words in their name: the list of words, to add or remove some.",
		extendedDescription:
			"{Interpunct} needs Ban Members, and its highest role must be above the member's roles. It's also in {Command|settings}.",
	},
	/** its part of /settings */
	area: {
		name: "Autoban",
		summary: (n: number) =>
			plural(n, { one: plain`${n} word`, other: plain`${n} words` }),
		off: "Off",
	},
	/** a warning: why the bot can't post in the chosen channel (a sentence without its full stop) */
	cantPost: (why: Text) => md`${why}.`,
});

declare module "../../framework/i18n" {
	interface Catalog {
		autoban: typeof en;
	}
}
