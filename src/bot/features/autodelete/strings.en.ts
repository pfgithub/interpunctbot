// The autodelete feature's text in English (plans/framework.md, "Text and locales").

import {
	defineCatalog,
	joinPlain,
	md,
	plain,
	pluralsOf,
	type Plain,
} from "../../framework/i18n";
import { joinText, type Text } from "../../framework/markup";

const plural = pluralsOf("en");

/** Mentions or code spans one after another, with ", " between them. */
const commaList = (items: readonly Text[]) =>
	items.reduce((a, b) => md`${a}, ${b}`);

/** What a rule's sentence says, as format-rule.ts puts it together. */
type Sentence = {
	/** which messages (rule.which) */
	which: Text;
	/** whose messages: mentions of users and roles (none: anyone's) */
	who: Text | undefined;
	/** where: channel mentions (none: every channel) */
	channels: Text | undefined;
	/** after how long (t.framework.format.duration) */
	after: Plain;
	/** whose messages are kept: role mentions */
	keep: Text | undefined;
	/** only right in the channels, not in their threads (rule.exactChannels) */
	exact: boolean;
};

/** "messages starting with … from … in … after …, except from …." */
const sentenceRest = (s: Sentence) =>
	md`${s.which}${s.who ? md` from ${s.who}` : ""} ${s.channels ? md`in ${s.channels}` : "in every channel"} after ${s.after}${s.keep ? md`, except from ${s.keep}` : ""}.${s.channels && s.exact ? " Not in threads." : ""}`;

export const en = defineCatalog({
	/** the guide, /help/autodelete (docs text) */
	guide: {
		title: "Autodelete",
		summary:
			"Delete messages automatically: by channel, by who sent them, or by what they say",
		/** `limit`: how many rules a server can have */
		short: (limit: number) =>
			plain`## Autodelete
Autodelete rules make {Interpunct} delete messages a set time after they're sent. Use them for a channel that clears itself, to tidy up another bot's replies, or to keep a media channel free of chatter.

### Set it up
1. Use {Command|autodelete}: a panel with your rules opens, only for you.
2. Press **Add a rule**. A rule is made of parts, each with its own menu:
   - **Delete messages in**: some channels or categories, or every channel.
   - **From**: some users, bots or roles, or anyone.
   - **Which messages**: every message; chat only (messages without a link, a file or an embed, for a media channel); or messages that start with some text, like other bots' commands.
   - **Delete after**: a time from the menu, or **Custom…** to type one, like \`90s\` or \`2h 30m\`.
   - **Keep the messages of**: members with some roles, like your moderators.
3. The rule reads as a sentence below the parts. Press **Add the rule**.
4. Each rule shows as a card. A green card works; an orange one says what {Interpunct} is missing, usually the Manage Messages permission in a channel.

To change a rule, press its **Edit**. The ⋯ menu there turns it off or deletes it (**Undo** puts it back). With more than a few rules, the channel menu at the top shows only the rules that delete in one channel.

### Publish announcements
{Interpunct} can publish every new message in an announcement channel to the servers that follow it. Use {Command|autopublish}, or **Publish announcements** in the panel, and choose the channels in its menu. They show in the panel as one card. To stop, take the channel out of the menu.

### Commands
{CmdSummary|autodelete}
{CmdSummary|autopublish}

### Common problems
- Nothing is deleted: {Interpunct} needs Manage Messages in that channel. The rule's card turns orange and says where.
- "Paused in #channel": {Interpunct} couldn't delete messages there for a few minutes, so it stopped trying. Give it Manage Messages in the channel; the rule starts again by itself with the next message there.
- Messages aren't published: {Interpunct} needs Manage Messages in the announcement channel to publish others' messages. The card says so.
- Old messages stay: a rule only deletes messages sent after you add it.
- Messages that were already waiting to be deleted are still deleted after you delete a rule.
- "a server can have ${limit} rules": autopublish rules count too. Delete the ones you don't use, or ask on [the support server](<https://interpunct.info/support>).`,
		more: `### Threads and categories
A rule for a channel also deletes in the channel's threads, and a rule for a category deletes in the channels in it. To keep a rule to the channels themselves, choose **Only in these channels** in the menu below **Delete messages in**. Its card then says "not in threads". Rules set up with the old \`autodelete add\` commands keep to their channels.

### What members see
Their messages disappear after the time, with no notice. Members with Manage Messages in the channel can keep a message by putting \`{{DoNotDelete}}\` in it, and so can webhooks (other bots' and integrations' posts). A message that is pinned before its time is up is kept. Chat in a media channel never deletes bots' messages.`,
	},
	/** /autopublish's docs (docs text) */
	autopublish: {
		description:
			"Publish every new message in announcement channels to the servers that follow them. The page has a menu of the announcement channels: choose some, and each new message there is published the moment it's sent. Messages someone already published are skipped. The page is also in the {Command|autodelete} panel, as **Publish announcements**.",
		extendedDescription:
			"{Interpunct} needs Manage Messages in the channels; the page says where it's missing.",
	},
	/** the owner's `setautodeletelimit` */
	owner: {
		description: "setautodeletelimit",
		args: {
			guild: "server id",
			limit: "new limit",
		},
		updated: (guild: string, old: number, limit: number) =>
			md`Autodelete limit for [${guild}] updated from [${old}] to [${limit}]`,
	},
	/** what the old commands say */
	removed: {
		// prettier-ignore
		what: md`Autodelete rules are set up`,
		// prettier-ignore
		after: md`, then **Add a rule**, or **Edit** on a rule to change or remove it.`,
		// prettier-ignore
		restrict: (panel: Text) =>
			md`It was never finished. To delete the messages of members with a role, add a rule in ${panel} with the role under **From**.`,
		// prettier-ignore
		bypass: md`It was never finished. Members with Manage Messages in a channel can keep a message by putting \`{{DoNotDelete}}\` in it.`,
	},
	/** /diagnose's part */
	diagnose: (call: Text) =>
		md`### Autodelete\n${call} shows each rule and says which ones can't delete, and why.`,
	/** a rule in words (format-rule.ts) */
	rule: {
		/** mentions of channels, users or roles */
		mentions: commaList,
		/** texts a message starts with, in code style, then how many more there are */
		prefixes: (shown: readonly Text[], more: number) => {
			if (!shown.length) return joinText([], "");
			const list = shown.reduce((a, b) => md`${a} or ${b}`);
			return more > 0 ? md`${list} and ${more} more` : list;
		},
		/** which messages a rule deletes, in a sentence */
		which: {
			// prettier-ignore
			all: md`every message`,
			// prettier-ignore
			chat: md`chat (messages without a link, a file or an embed)`,
			prefix: (prefixes: Text) => md`messages starting with ${prefixes}`,
		},
		/** which messages, starting a card's line */
		whichFirst: {
			// prettier-ignore
			all: md`Every message`,
			// prettier-ignore
			chat: md`Chat (messages without a link, a file or an embed)`,
			prefix: (prefixes: Text) => md`Messages starting with ${prefixes}`,
		},
		/** a delete rule as a sentence */
		sentence: (s: Sentence) => md`Deletes ${sentenceRest(s)}`,
		/** the sentence of a rule that's off */
		offSentence: (s: Sentence) =>
			md`⏸️ **This rule is off.** When it's on, it deletes ${sentenceRest(s)}`,
	},
	/** what a server is told when it has as many rules as its limit */
	ruleLimit: (limit: number) =>
		md`A server can have ${limit} ${plural(limit, { one: "rule", other: "rules" })}. Delete the ones you don't use, or ask on [the support server](<https://interpunct.info/support>).`,
	/** the panel */
	panel: {
		cantDelete: (channels: Text, bot: Text) =>
			md`⚠️ Can't delete messages in ${channels}. Give ${bot} **Manage Messages** there`,
		pausedStuck: (channels: Text, bot: Text) =>
			md`⏸️ Paused in ${channels} because messages there couldn't be deleted. Give ${bot} **Manage Messages** there, and the rule starts again with the next message`,
		pausedBack: (channels: Text) =>
			md`⏸️ Paused in ${channels}, where messages couldn't be deleted. They can be now, so the rule starts again with the next message there`,
		cantDeleteMost: (bot: Text) =>
			md`⚠️ Can't delete messages in most channels. Give ${bot} **Manage Messages**`,
		// prettier-ignore
		publishGone: md`⚠️ That channel is gone. Remove it from the list`,
		notAnnouncement: (channel: Text) =>
			md`⚠️ ${channel} isn't an announcement channel anymore, so messages there can't be published`,
		cantPublish: (channel: Text, bot: Text) =>
			md`⚠️ Can't publish others' messages in ${channel}. Give ${bot} **Manage Messages** there`,
		/** a rule's card: its first line, then a small one */
		card: (head: Text, sub: Text, off: boolean) =>
			off ? md`⏸️ **Off** · ${head}\n-# ${sub}` : md`${head}\n-# ${sub}`,
		/** publishing as one card on the list: its channels */
		publishCard: (channels: Text) =>
			md`📣 **Published automatically** in ${channels}\n-# Every new message there goes to the servers following it`,
		publishHead: (channel: Text) =>
			md`📣 ${channel} · published automatically`,
		// prettier-ignore
		publishSub: md`Every new message goes to the servers following it`,
		// prettier-ignore
		inertHead: md`💤 Does nothing`,
		// prettier-ignore
		inertSub: md`A kind of rule inter·punct doesn't run. Delete it`,
		/** where (channel mentions, none: every channel) and after how long */
		deleteHead: (channels: Text | undefined, after: Plain | string) =>
			channels
				? md`${channels} · after ${after}`
				: md`Every channel · after ${after}`,
		// prettier-ignore
		onlyRoles: md`Only some roles' messages`,
		/**
		 * which messages (rule.whichFirst), from whom, whose are kept, and whether only right
		 * in the channels (rule.exactChannels)
		 */
		deleteSub: (
			which: Text,
			who: Text | undefined,
			keep: Text | undefined,
			exact: boolean,
		) =>
			md`${which}${who ? md` from ${who}` : ""}${keep ? md`, except from ${keep}` : ""}${exact ? " · not in threads" : ""}`,
		edit: "Edit",
		/** the list's summary, with a channel chosen in its menu */
		filtered: (shown: number, of: number, channel: Text) =>
			md`${shown} of ${of} rules delete in ${channel}`,
		/** the rules' summary (as the area's summary) under the heading */
		summaryText: (summary: Plain | string) => md`${summary}`,
		filterPlaceholder: "Show the rules for one channel",
		/** at the top of the list after Delete this rule, with Undo */
		// prettier-ignore
		deletedRule: md`🗑️ Rule deleted.`,
		undo: "Undo",
		add: "Add a rule",
		publish: "Publish announcements",
	},
	/** the publishing page */
	publish: {
		back: "‹ Back",
		// prettier-ignore
		heading: md`## 📣 Publish announcements\n-# Every new message in these announcement channels is published to the servers that follow them, the moment it's sent. Messages someone published already are skipped.`,
		published: (channels: Text) => md`Published: ${channels}`,
		// prettier-ignore
		nothing: md`Nothing is published automatically. Choose channels below.`,
		placeholder: "Choose announcement channels",
	},
	/** the rule page */
	draft: {
		/** a part's heading and hint */
		part: (title: Plain, hint: Plain) => md`**${title}**\n-# ${hint}`,
		cancel: "‹ Cancel",
		turnOn: "Turn this rule on",
		turnOff: "Turn this rule off",
		delete: "Delete this rule",
		where: "Delete messages in",
		whereHint: "Channels or categories. None chosen: every channel.",
		wherePlaceholder: "Every channel",
		/** whether a rule with channels also deletes in their threads (rule.exactChannels) */
		reachPlaceholder: "Threads",
		nested: "Also in their threads",
		nestedDescription: "And in the channels of a chosen category",
		exact: "Only in these channels",
		exactDescription: "Not in their threads, nor in a category's channels",
		/** categories or forums chosen with Only in these channels */
		exactNothing: (channels: Text) =>
			md`⚠️ No message is sent right in ${channels}, so the rule deletes nothing there. Choose **Also in their threads** to delete in their channels and posts.`,
		from: "From",
		fromHint: "Users, bots or roles. None chosen: anyone.",
		fromPlaceholder: "Anyone",
		// prettier-ignore
		whichHeading: md`**Which messages**`,
		whichPlaceholder: "Which messages",
		all: "Every message",
		chat: "Chat only",
		chatDescription:
			"Keeps messages with a link, a file or an embed: for media channels",
		prefix: "Messages that start with some text…",
		prefixDescription: "Like other bots' commands",
		startingWith: (prefixes: Text) => md`-# Starting with ${prefixes}`,
		/** the closed part with every text a rule starts with */
		allTexts: (n: number) => plain`All ${n} texts`,
		change: "Change",
		after: "Delete after",
		afterHint: "How long a message stays.",
		/** a time as typed, for Custom…'s description */
		customExample: "90s or 2h 30m",
		keep: "Keep the messages of",
		keepHint:
			"Members with these roles, like your moderators. None chosen: no one's are kept.",
		keepPlaceholder: "No one",
		// prettier-ignore
		everything: md`⚠️ This would delete every message in the server. Choose channels, people or which messages.`,
		// prettier-ignore
		newHeading: md`## New rule`,
		// prettier-ignore
		changeHeading: md`## Change the rule`,
		addRule: "Add the rule",
		save: "Save changes",
		back: "‹ Back",
		// prettier-ignore
		onlyDelete: md`-# This kind of rule can only be deleted here.`,
		/** "That rule was deleted already." */
		ruleWord: "rule",
		tooManyStored: (n: number) =>
			md`This rule has ${n} texts to start with, more than the form holds. To change them, add a new rule and delete this one.`,
		/** what was typed on the rule page that keeps it from being saved: one under its part */
		problem: (problem: Text) => md`⚠️ ${problem}`,
		/** the answer to a form kept with a problem (tooManyTyped, notATime, tooLong) */
		kept: (problem: Text) =>
			md`${problem}\n-# What you typed is kept on the page. Change it there before you save the rule.`,
		tooManyTyped: (max: number, n: number) =>
			md`A rule can have at most ${max} texts to start with, and you typed ${n}. Put the others in another rule.`,
		notATime: (typed: Text) =>
			md`${typed} isn't a time of at least a second. Try something like \`90s\`, \`2h 30m\` or \`3 days\`.`,
		// prettier-ignore
		tooLong: md`A rule can wait at most a year. Try a shorter time.`,
	},
	/** the forms */
	prefixForm: {
		title: "Messages starting with…",
		label: "Starting with",
		description: "One per line. Upper and lower case must match.",
		placeholder: "!rank\nhttps://tenor.com/",
	},
	customForm: {
		title: "Delete after",
		label: "Delete after",
		description: "Like 90s, 2h 30m or 3 days.",
	},
	command: {
		description:
			"Set up the rules that delete messages a set time after they're sent: a panel of the rules, to add, change, delete and filter them.",
		slashDescription:
			"Set up rules that delete messages a set time after they're sent.",
		listDescription:
			"Opens the autodelete panel, as {Command|autodelete} does.",
	},
	/** its part of /settings */
	area: {
		name: "Autodelete",
		none: "No rules yet.",
		rules: (n: number) =>
			plural(n, { one: plain`${n} rule`, other: plain`${n} rules` }),
		publishing: (n: number) =>
			plural(n, {
				one: plain`📣 ${n} channel published`,
				other: plain`📣 ${n} channels published`,
			}),
		paused: (n: number) => plain`⏸️ ${n} paused`,
		failing: (n: number) =>
			plural(n, {
				one: plain`⚠️ ${n} needs fixing`,
				other: plain`⚠️ ${n} need fixing`,
			}),
		/** the parts, one after another */
		joined: (parts: readonly (Plain | string)[]) => joinPlain(parts, " · "),
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		autodelete: typeof en;
	}
}
