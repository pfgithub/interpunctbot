// The channels feature's text in English (plans/framework.md, "Text and locales").

import {
	defineCatalog,
	type Plain,
	md,
	plain,
	pluralsOf,
} from "../../framework/i18n";
import type { Text } from "../../framework/markup";

const plural = pluralsOf("en");

/** "1 message", "3 messages" */
const messages = (n: number) =>
	plural(n, { one: plain`${n} message`, other: plain`${n} messages` });

export const en = defineCatalog({
	/** the channels topic page (docs text) */
	page: {
		title: "Channels",
		summary:
			"Purge messages, set any slowmode, send to several channels, keep a message at the bottom",
		short: `## Channels
Tools for keeping channels tidy: delete a batch of messages, set a slowmode Discord's menu doesn't offer, post one message in several channels, and keep a message at the bottom of a channel.

### Commands
{CmdSummary|purge}
{CmdSummary|slowmode}
{CmdSummary|send}
{CmdSummary|pinbottom}
{CmdSummary|spoiler}

### On a message
Right-click (or tap and hold) a message, then Apps:
- **Delete from here down** deletes it and every message after it, up to 100, so you don't have to count them.
- **Edit message** changes a message {Interpunct} sent: its text, or its design.
- **View source** shows a message's text with its formatting, to copy.

### Related
{LinkSummary|/help/autodelete}
{LinkSummary|/help/messages}

### Common problems
- {Command|purge} does nothing or fails: {Interpunct} needs Manage Messages in the channel.
- {Command|slowmode} fails: {Interpunct} needs Manage Channels, and the slowmode can be at most 6 hours.
- {Command|send} or {Command|pinbottom} skips a channel: {Interpunct} needs to see the channel and send messages in it.`,
	},
	/** what old commands answer after "isn't a command anymore." or "has a new home." */
	removed: {
		// prettier-ignore
		noChannelSpaces: md`Discord doesn't let bots put spaces in channel names.`,
		// prettier-ignore
		roleIds: md`To see a role's ID, turn on Developer Mode in Discord's settings (Advanced), then right-click the role in Server Settings → Roles and choose Copy Role ID.`,
		// prettier-ignore
		usePolls: md`Discord has polls of its own. Press the + next to the message box, then Create Poll.`,
		// prettier-ignore
		permReplacements: md`It was never finished.`,
		/** `spyfall` */
		useForGames: (play: Text) => md`Use ${play} for inter·punct's games.`,
		/** `settings lists` */
		useForLists: (command: Text) =>
			md`Use ${command}, then **Add a quote list**, to make a quote list.`,
		/** `settings discmoji` */
		useForEmoji: (emoji: Text) =>
			md`Use ${emoji} to choose who can use an emoji.`,
		/** `settings rankmoji` */
		useForRankEmoji: (quickrank: Text) =>
			md`Use ${quickrank}, then **Edit** on a rank, to set its emoji.`,
		/** `settings speedrun` */
		useForSpeedrun: (speedrun: Text) =>
			md`Use ${speedrun}, then **Choose a game**.`,
		/** `settings nameScreening`, `settings events` */
		use: (command: Text) => md`Use ${command}.`,
	},
	send: {
		/** the usage line's placeholders */
		labels: ["channels", "message"],
		description:
			"Write a message and have inter·punct post it in this channel or several others.",
		extendedDescription:
			'The form has a menu of channels, with this one chosen, and the message: text, or a design code from the website. The message never pings anyone. You need Manage Messages, and in each channel Send Messages and Manage Messages.\n\nThe text form takes the channels as mentions anywhere in it, and posts the rest without mentions. Without channels, it answers with a Write button that opens the form. When some channels refuse the message, **Keep editing** opens the form again with those channels.\n\n### Common problems\n- "You need the Manage Messages permission in #channel to have inter·punct post there" → Get Manage Messages in that channel, or choose another.\n- "Couldn\'t post in #channel" → Give {Interpunct} View Channel and Send Messages there.',
		examples: [
			"send {Mention|#rules} {Mention|#general} Welcome to the server!",
		],
		/** the text form's answer with no channel mentioned */
		// prettier-ignore
		pressWrite: md`Press **Write** to write the message and choose the channels. inter·punct posts it there.`,
		write: "Write",
		/** `sendmsg`, `channels sendMany` */
		moved: (send: Text) =>
			md`Use ${send}: it opens a form for the message and the channels.`,
	},
	slowmode: {
		/** the usage line's placeholders */
		labels: { duration: "time", channel: "channel" },
		description:
			"Set the slowmode of this channel or another to any time up to 6 hours, like 5s or 45m.",
		extendedDescription:
			"Discord's menu only offers a few values. This takes any time, rounded up to whole seconds. Set it to 0s to turn slowmode off. **Undo** under the answer puts back the slowmode it had, unless someone changed it since. The slash form suggests common times and the channel's slowmode now. It works where Discord has slowmode: text, voice, stage, forum and media channels, and threads (in a forum or media channel, it is the wait between new posts). You need Manage Channels in the channel.\n\n### Common problems\n- \"Discord has no slowmode in announcement channels or categories.\" → Pick another channel.",
		examples: ["slowmode 45 minutes", "slowmode 5s {Mention|#other}"],
		args: {
			duration:
				"How long members wait between messages, like 5s or 45m, up to 6h (0s turns it off)",
			channel:
				"The channel or thread to set slowmode in (leave empty for this one)",
		},
		/** a slowmode of 0 */
		off: "off",
		/** a slowmode of 0, as a suggestion of the duration option */
		offChoice: "Off",
		/** what a denial says the member tried */
		setIt: "set its slowmode",
		/** the duration's first suggestion on slash: the channel's slowmode now */
		current: (duration: Plain | string) => plain`${duration} (now)`,
		/** the audit log reason's action ("Set by Alice (123)") */
		auditSet: "Set",
		notHere:
			"Discord has no slowmode in announcement channels or categories.",
		tooLong: "Slowmode can be at most 6 hours.",
		isOff: (channel: Text) => md`Slowmode in ${channel} is off now.`,
		isNow: (channel: Text, duration: Plain | string) =>
			md`Slowmode in ${channel} is ${duration} now.`,
		undo: "Undo",
		/** after Undo */
		isBack: (channel: Text, duration: Plain | string) =>
			md`Slowmode in ${channel} is ${duration} again.`,
		isOffAgain: (channel: Text) => md`Slowmode in ${channel} is off again.`,
		/** Undo after someone else changed the slowmode; `duration` is "off" or a time */
		changedSince: (channel: Text, duration: Plain | string) =>
			md`The slowmode in ${channel} was changed since then and is ${duration} now, so Undo changed nothing.`,
		/** `slowmode set` */
		moved: (slowmode: Text) =>
			md`Use ${slowmode} in the channel, with the time.`,
	},
	spoiler: {
		description: "Post an image or file as a spoiler.",
		extendedDescription:
			"Discord's phone app can't mark a picture as a spoiler, so this does it for you.\n\n- With the slash command, pick the file and add text if you like. {Interpunct} posts both as spoilers.\n- In the text form, attach one file to your command and add text if you like. {Interpunct} deletes your message and posts \"@you sent a spoiler:\" with your text and the file, both hidden as spoilers. It needs Manage Messages in the channel for this.\n\nBoth keep the file's alt text.",
		examples: ["spoiler secret"],
		args: {
			text: "Text to post hidden with the file",
			image: "The image or file to post as a spoiler",
		},
		tooLarge: "That file is too big to post again: 25 MB at most.",
		attach: "Attach a file.",
		attachOne: "Attach only one file.",
		/** the text form's post; `hidden` is the text as a spoiler, or nothing */
		sent: (user: Text, hidden: Text | string) =>
			md`${user} sent a spoiler: ${hidden}`,
	},
	purge: {
		description:
			"Delete the last messages in this channel, skipping pinned ones. Filter by member, bots or text.",
		extendedDescription:
			'In the text form, your command message is one of them. {Interpunct} asks first, since deleted messages can\'t come back. It says whose messages go and when the oldest was sent. Only you can answer, and **Don\'t ask again** deletes them and stops the question for you in this server. Pinned messages count toward the number but are kept.\n\nTo delete only some of the last messages, add filters: a member, **bots** (messages from bots and webhooks), or **contains** and a text (in any case, at most 25 characters). Only messages that match every filter go, and the question lists the filters. Messages older than about two weeks are deleted one at a time, which is slower, and the answer counts them meanwhile, then says what was deleted. In the text form, that answer goes after a few seconds. {Interpunct} needs Manage Messages in the channel.\n\nTo delete a message and every one after it without counting them, right-click (or tap and hold) the first one and choose Apps → Delete from here down.\n\n### Common problems\n- "inter·punct needs the Manage Messages permission in this channel to use purge." → Give {Interpunct} Manage Messages in the channel.\n- "That message is more than 100 messages up" → Delete from a message further down, then again.',
		examples: [
			"purge 4",
			"purge 101",
			"purge 50 bots",
			"purge 20 {Mention|@Alice} contains discord.gg",
		],
		/** the usage line's placeholders */
		labels: {
			count: "message count",
			user: "member",
			/** the keyword itself: the text form takes it as written */
			bots: "bots",
			contains: "contains text",
		},
		args: {
			count: "How many of the last messages to look at, from 1 to 100",
			user: "Only delete messages from this member",
			bots: "Only delete messages from bots and webhooks",
			contains: "Only delete messages with this text in them",
		},
		/** the text to look for is longer than `max` characters */
		containsTooLong: (max: number) =>
			plain`The text to look for can be at most ${max} characters.`,
		/** what's wrong with the count */
		count: {
			// prettier-ignore
			tooLow: md`The count must be at least 1.`,
			// prettier-ignore
			tooHigh: md`The count must be between 1 and 100.`,
			// prettier-ignore
			notWhole: md`The count must be a whole number.`,
		},
		/** the progress, before any is deleted */
		deleting: (total: number) => md`**Deleting ${messages(total)}…**`,
		/** the progress while old messages go one at a time */
		deletingSlowly: (total: number, deleted: number) =>
			md`**Deleting ${messages(total)}…**\n${deleted} of ${total} deleted.\n-# Messages older than two weeks go one at a time, so this takes a while.`,
		/** the confirmation's question */
		lastInChannel: (count: number) =>
			plain`Delete the last ${messages(count)} in this channel?`,
		/** with filters, which the detail lists */
		matchingInLast: (count: number) =>
			plain`Delete the matching messages among the last ${messages(count)} in this channel?`,
		/** the filters, one line each, in the confirmation's detail */
		only: {
			from: (user: Text) => md`Only messages from ${user}.`,
			// prettier-ignore
			bots: md`Only messages from bots and webhooks.`,
			containing: (text: Text) => md`Only messages containing “${text}”.`,
		},
		thisMessage: "Delete this message?",
		thisAndAfter: (after: number) =>
			plain`Delete this message and the ${messages(after)} after it?`,
		/** the confirmation's button */
		action: (count: number) => plain`Delete ${messages(count)}`,
		actionMatching: "Delete matching messages",
		/** with filters, when none of the last messages match */
		noneMatched: (count: number) =>
			plain`None of the last ${messages(count)} match, so nothing was deleted.`,
		/** the confirmation's small print: whose messages go, and when the oldest was sent (seconds since 1970) */
		whose: (authors: Text, oldest: number) =>
			md`-# From ${authors}, the oldest <t:${oldest}:R>`,
		/** a member in `whose`, with how many of their messages go */
		author: (user: Text, count: number) => md`${user} (${count})`,
		/** the members `whose` doesn't name */
		others: (n: number) =>
			plural(n, { one: md`${n} other`, other: md`${n} others` }),
		/** the confirmation's detail */
		pinnedKeptText:
			"The count includes your command message. Pinned messages are kept.",
		pinnedKept: "Pinned messages are kept.",
		pinnedKeptBeforeAnswer:
			"Pinned messages are kept. Messages sent before you answer go too.",
		beforeAnswer: "Messages sent before you answer go too.",
		/** for someone else's or an expired confirmation */
		use: (purge: Text) => md`use ${purge}`,
		does: "delete messages",
		nothing: "nothing was deleted",
		canceled: "Canceled. Nothing was deleted.",
		tooFar: "That message is more than 100 messages up, or it's gone. At most the last 100 can be deleted at once.",
		/** the result; `icon` is the success emoji */
		deleted: (icon: Text, total: number, kept: number) =>
			kept
				? md`${icon} Deleted ${messages(total)} in this channel. Kept ${kept} ${plural(kept, { one: "pinned message", other: "pinned messages" })}.`
				: md`${icon} Deleted ${messages(total)} in this channel.`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		channels: typeof en;
	}
}
