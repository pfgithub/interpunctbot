// The welcome feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, md, plain, type Plain } from "../../framework/i18n";
import type { Text } from "../../framework/markup";

/** what saving from Edit message did to the message it was opened on */
type Redone = "changed" | "kept" | "none";

export const en = defineCatalog({
	/** the guide, /help/messages (docs text) */
	guide: {
		title: "Welcome and goodbye",
		summary: "Post a message when someone joins or leaves the server",
		short: `## Welcome and goodbye
{Interpunct} can post a message in a channel when someone joins your server, and another when someone leaves (or is kicked or banned).

### Set it up
1. Use {Command|welcome}: a panel shows both messages, on or off.
2. Press **Edit** next to one: choose the channel and write the message. Put \`{Mention}\` where the member should be mentioned and \`{Name}\` where their name should go. It can be several lines.
3. **Preview** on its card shows the whole message, with you as the member.

A message is on when it has a channel and text. **Turn off** stops one and keeps its channel and text; **Turn on** starts it again. Whatever you save is kept, even unfinished; the panel says what's missing.

### What members see
A new member sees, for example, "Welcome {Mention|@newbie} (newbie)!" in {Mention|#welcome}, and only they are pinged. The message is exactly what you wrote: {Interpunct} adds nothing to it. A goodbye message mentions the member too, but they've left, so they aren't notified.

### Commands
{CmdSummary|welcome}

### Common problems
- "inter·punct can't send messages in #channel" or "inter·punct can't see #channel" under a message in the panel: give {Interpunct} View Channel and Send Messages in that channel, or choose another one.
- "2 members joined without it": {Interpunct} couldn't post the message for them (the channel was deleted, or it lost its permissions there). It doesn't try again for them. Fix what the panel says; the note goes away when the next message is posted, or when you save the message.
- Your @everyone, role or other mentions disappeared: only people with the Mention Everyone permission can put mentions in these messages.
- To put a mention or a custom emoji in a message: send it in any channel, right-click the message (on a phone, hold it), Copy Text, and paste it into the form.`,
	},
	/** what the old commands say */
	removed: {
		// prettier-ignore
		what: md`The welcome and goodbye messages are set up`,
		// prettier-ignore
		after: md`, then **Edit** on the message.`,
		/** `ip!messages` and /msgs setup; `now` is /welcome */
		renamed: (now: Text) =>
			md`The welcome and goodbye messages are set up in ${now}.`,
	},
	/** each message's own words */
	which: {
		welcome: {
			title: "Welcome",
			/** the form's title */
			formTitle: "Welcome message",
			/** what the form starts with when there's no message yet */
			start: "Welcome {Mention}!",
			/** under the form's text */
			// prettier-ignore
			hint: md`-# \`{Mention}\` mentions the new member (it pings only them) and \`{Name}\` is their name. Markdown and several lines work. For a mention or a custom emoji, send it in any channel, **Copy Text** from its menu, and paste it here.`,
			// prettier-ignore
			nothingPosted: md`Nothing is posted when someone joins.`,
			missedOne: (seconds: number) =>
				md`A member joined without it <t:${seconds}:R>`,
			missedMany: (count: number, seconds: number) =>
				md`${count} members joined without it since <t:${seconds}:R>`,
			/** after the form from Edit message */
			savedOn: (channel: Text, redone: Redone) =>
				redone === "changed"
					? md`Saved. The welcome message is posted in ${channel} when someone joins. This one is changed too.`
					: redone === "kept"
						? md`Saved. The welcome message is posted in ${channel} when someone joins. This one is left as it was, since it doesn't show who it was for.`
						: md`Saved. The welcome message is posted in ${channel} when someone joins.`,
			// prettier-ignore
			savedOff: (hasChannel: boolean) =>
				hasChannel
					? md`Saved. The welcome message is off because it has no text.`
					: md`Saved. The welcome message is off because it has no channel.`,
			/** after the form from Edit message, on a message turned off on the panel */
			savedTurnedOff: (panel: Text) =>
				md`Saved. The welcome message is turned off, and **Turn on** in ${panel} posts it again when someone joins.`,
		},
		goodbye: {
			title: "Goodbye",
			formTitle: "Goodbye message",
			start: "{Name} left the server.",
			// prettier-ignore
			hint: md`-# \`{Mention}\` mentions the member who left and \`{Name}\` is their name. Markdown and several lines work. For a mention or a custom emoji, send it in any channel, **Copy Text** from its menu, and paste it here.`,
			// prettier-ignore
			nothingPosted: md`Nothing is posted when someone leaves.`,
			missedOne: (seconds: number) =>
				md`A member left without it <t:${seconds}:R>`,
			missedMany: (count: number, seconds: number) =>
				md`${count} members left without it since <t:${seconds}:R>`,
			savedOn: (channel: Text, redone: Redone) =>
				redone === "changed"
					? md`Saved. The goodbye message is posted in ${channel} when someone leaves. This one is changed too.`
					: redone === "kept"
						? md`Saved. The goodbye message is posted in ${channel} when someone leaves. This one is left as it was, since it doesn't show who it was for.`
						: md`Saved. The goodbye message is posted in ${channel} when someone leaves.`,
			// prettier-ignore
			savedOff: (hasChannel: boolean) =>
				hasChannel
					? md`Saved. The goodbye message is off because it has no text.`
					: md`Saved. The goodbye message is off because it has no channel.`,
			/** after the form from Edit message, on a message turned off on the panel */
			savedTurnedOff: (panel: Text) =>
				md`Saved. The goodbye message is turned off, and **Turn on** in ${panel} posts it again when someone leaves.`,
		},
	},
	form: {
		channel: "Channel",
		channelDescription: "None: the message is off.",
		message: "Message",
		messageDescription:
			"Text, or a design code from the website. Empty: off.",
		/** after saving a message that can't be posted: why, in sentences */
		kept: (problems: Text) =>
			md`${problems}\nSaved as you wrote it, but it isn't posted until that's fixed.`,
		// prettier-ignore
		mentionsRemoved: md`Other mentions were removed. Only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.`,
	},
	panel: {
		/** under the heading */
		// prettier-ignore
		about: md`A message posted when someone joins the server, and another when someone leaves.`,
		/** a message's card: its icon, name and channel (or Off, or Not set up), then the start of its text */
		card: (icon: string, title: Plain | string, status: Text, line: Text) =>
			md`${icon} ${title} · ${status}\n-# ${line}`,
		/** the status of a message without a channel or a text */
		// prettier-ignore
		notSetUp: md`Not set up`,
		/** the status of a message turned off with its channel and text kept */
		// prettier-ignore
		turnedOff: md`Off`,
		preview: "Preview",
		turnOff: "Turn off",
		turnOn: "Turn on",
		/** the start of a designed message */
		designed: (gist: Text) => md`✨ ${gist}`,
		edit: "Edit",
		problem: (problem: Text) => md`⚠️ ${problem}`,
		/** why its text can't be posted, in sentences */
		textProblem: (problem: Text) =>
			md`⚠️ ${problem} Until then, it isn't posted.`,
		/** the message was saved by someone who can't send messages in its channel */
		setterCantPost: (channel: Text) =>
			md`Whoever saved it last can't send messages in ${channel}, so inter·punct doesn't post it there for them. Someone who can has to save it`,
		/** why it isn't posted, then how many members missed it */
		problemAndMissed: (problem: Text, missed: Text) =>
			md`${problem}. ${missed}`,
		refused: (missed: Text, channel: Text) =>
			md`${missed} because Discord didn't let inter·punct post in ${channel}. Check that inter·punct has **View Channel** and **Send Messages** there`,
		canPostNow: (missed: Text, channel: Text) =>
			md`${missed}. inter·punct can post in ${channel} now, so the next one gets it`,
		// prettier-ignore
		noMessage: md`No message yet. Write one to turn it on`,
		// prettier-ignore
		noChannel: md`No channel yet. Choose one to turn it on`,
	},
	command: {
		description:
			"Set up the welcome and goodbye messages: a panel with a form for each and a preview.",
	},
	/** its part of /settings */
	area: {
		name: "Welcome and goodbye",
		/** one message's summary, on: its channel (a mention), and whether it isn't posted */
		on: (title: Plain, channelId: string, notPosted: boolean) =>
			notPosted
				? plain`${title}: <#${channelId}> ⚠️ not posted`
				: plain`${title}: <#${channelId}>`,
		/** one message's summary, off: turned off with its channel and text kept, or not set up */
		off: (title: Plain, turnedOff: boolean) =>
			turnedOff ? plain`${title}: off` : plain`${title}: not set up`,
		both: (welcome: Plain, goodbye: Plain) =>
			plain`${welcome} · ${goodbye}`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		welcome: typeof en;
	}
}
