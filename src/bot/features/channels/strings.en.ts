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
	/** the channels topic page (docs markup) */
	page: {
		title: "Channels",
		summary:
			"Purge messages, set any slowmode, send to several channels, keep a message at the bottom",
		short: `{Title|Channels}
Tools for keeping channels tidy: delete a batch of messages, set a slowmode Discord's menu doesn't offer, post one message in several channels, and keep a message at the bottom of a channel.

{Heading|Commands}
{CmdSummary|purge}
{CmdSummary|slowmode}
{CmdSummary|send}
{CmdSummary|pinbottom}
{CmdSummary|spoiler}

{Heading|On a message}
Right-click (or tap and hold) a message, then Apps → interpunct:
- {Bold|Delete from here down} deletes it and every message after it, up to 100, so you don't have to count them.
- {Bold|Edit} changes a message {Interpunct} sent: its text, or its design.
- {Bold|View source} shows a message's text with its formatting, to copy.

{Heading|Related}
{LinkSummary|/help/autodelete}
{LinkSummary|/help/messages}

{Heading|Common problems}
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
		usePolls: md`Discord has polls of its own: press the + next to the message box, then Create Poll.`,
		// prettier-ignore
		permReplacements: md`It was never finished.`,
		/** `spyfall` */
		useForGames: (play: Text) => md`Use ${play} for the games I have.`,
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
			'The form has a menu of channels, with this one chosen, and the message: text, or a design code from the website. The message never pings anyone. You need Manage Messages, and in each channel Send Messages and Manage Messages.\n\nThe text form takes the channels as mentions anywhere in it, and posts the rest without mentions; without channels, it answers with a Write button that opens the form.\n\n{Heading|Common problems}\n- "You need Manage Messages in #channel to have me post there" → Get Manage Messages in that channel, or choose another.\n- "I couldn\'t post in #channel" → Give {Interpunct} View Channel and Send Messages there.',
		examples: [
			"send {Channel|rules} {Channel|general} Welcome to the server!",
		],
		args: {
			message:
				"The channels to post in, as mentions, and the text to post",
		},
		/** the text form's answer with no channel mentioned */
		// prettier-ignore
		pressWrite: md`Press **Write** to write the message and choose the channels; I'll post it there.`,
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
			'Discord\'s menu only offers a few values; this takes any time, rounded up to whole seconds. Set it to 0s to turn slowmode off. **Undo** under the answer puts back the slowmode it had. It works on text channels only. You need Manage Channels in the channel.\n\n{Heading|Common problems}\n- "Slowmode can only be set on text channels." → Pick a text channel (not announcement, voice or forum).',
		examples: ["slowmode 45 minutes", "slowmode 5s {Channel|other}"],
		args: {
			duration:
				"How long members wait between messages, like 5s or 45m, up to 6h (0s turns it off)",
			channel:
				"The text channel to set slowmode in (leave empty for this one)",
		},
		/** a slowmode of 0 */
		off: "off",
		needPermission: (channel: Text) =>
			md`You need permission to Manage Channels in ${channel} to set its slowmode.`,
		/** the audit log reason's action ("Set by Alice (123)") */
		auditSet: "Set",
		textOnly: "Slowmode can only be set on text channels.",
		tooLong: "Slowmode can be at most 6 hours.",
		isOff: (channel: Text) => md`Slowmode in ${channel} is off now.`,
		isNow: (channel: Text, duration: Plain | string) =>
			md`Slowmode in ${channel} is ${duration} now.`,
		undo: "Undo",
		/** after Undo; `duration` is "off" or a time */
		isBack: (channel: Text, duration: Plain | string) =>
			md`Slowmode in ${channel} is back to ${duration}.`,
		/** `slowmode set` */
		moved: (slowmode: Text) =>
			md`Use ${slowmode} in the channel, with the time.`,
	},
	spoiler: {
		description: "Post an image or file as a spoiler.",
		extendedDescription:
			'- With the slash command, pick the file and add text if you like: {Interpunct} posts both as spoilers.\n- In the text form, attach one file to your command and add text if you like. {Interpunct} deletes your message and posts "@you sent a spoiler:" with your text and the file, both hidden as spoilers. It needs Manage Messages in the channel for this.',
		examples: ["spoiler secret"],
		args: {
			text: "Text to post hidden with the file",
			image: "The image or file to post as a spoiler",
		},
		tooLarge: "That file is too big for me to post again: 25 MB at most.",
		attach: "Attach an image.",
		attachOne: "Attach only one image.",
		/** the text form's post; `hidden` is the text as a spoiler, or nothing */
		sent: (user: Text, hidden: Text | string) =>
			md`${user} sent a spoiler: ${hidden}`,
		/** the slash command's post without text */
		// prettier-ignore
		spoiler: md`Spoiler`,
	},
	purge: {
		description:
			"Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept.",
		extendedDescription:
			'In the text form, your command message is one of them. {Interpunct} asks first, since deleted messages can\'t come back: only you can answer, and {Bold|Don\'t ask again} deletes them and stops the question for you in this server. Messages older than about two weeks are deleted one at a time, which is slower; the question counts them meanwhile, then says what was deleted. {Interpunct} needs Manage Messages in the channel.\n\nTo delete a message and every one after it without counting them, right-click (or tap and hold) the first one and choose Apps → interpunct → Delete from here down.\n\n{Heading|Common problems}\n- "I need the Manage Messages permission in this channel to use purge." → Give {Interpunct} Manage Messages in the channel.\n- "That message is more than 100 messages up" → Delete from a message further down, then again.',
		examples: ["purge 4", "purge 101"],
		/** the usage line's placeholder */
		label: "message count",
		args: { count: "How many messages to delete, from 1 to 100" },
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
		thisMessage: "Delete this message?",
		thisAndAfter: (after: number) =>
			plain`Delete this message and the ${messages(after)} after it?`,
		/** the confirmation's button */
		action: (count: number) => plain`Delete ${messages(count)}`,
		/** the confirmation's detail */
		pinnedKeptText:
			"Pinned messages are kept. Your command message is one of them.",
		pinnedKept: "Pinned messages are kept.",
		pinnedKeptBeforeAnswer:
			"Pinned messages are kept. Messages sent before you answer go too.",
		beforeAnswer: "Messages sent before you answer go too.",
		/** for someone else's or an expired confirmation */
		use: (purge: Text) => md`use ${purge}`,
		does: "delete messages",
		nothing: "nothing was deleted",
		canceled: "Canceled. Nothing was deleted.",
		tooFar: "That message is more than 100 messages up (or gone): I can delete at most the last 100 at once.",
		/** the result; `icon` is the success emoji */
		deleted: (icon: Text, total: number, kept: number) =>
			kept
				? md`${icon} Deleted ${messages(total)} in this channel. Kept ${kept} ${plural(kept, { one: "pinned message", other: "pinned messages" })}.`
				: md`${icon} Deleted ${messages(total)} in this channel.`,
		/** the message action */
		fromHere: "Delete from here down",
		needPermission: (channel: Text) =>
			md`You need permission to Manage Messages in ${channel} to delete messages there.`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		channels: typeof en;
	}
}
