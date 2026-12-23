// The tickets feature's text in English (plans/framework.md, "Text and locales").

import {
	defineCatalog,
	md,
	plain,
	pluralsOf,
	type Plain,
} from "../../framework/i18n";
import { concatText, Text } from "../../framework/markup";

const plural = pluralsOf("en");

/** The texts with `separator` between them. */
const joinWith = (texts: readonly Text[], separator: string): Text =>
	texts.reduce((a, b) => concatText(concatText(a, new Text(separator)), b));

const setupPage = `## Ticket setup

Everything is in one place: {Command|ticket}. You need Manage Server, Manage Channels and Manage Roles to open it: it makes channels and sets who can see them. The top of it says whether tickets work and, if not, what's missing.

### 1. The category
Each ticket is a channel in a category that only the member and your staff can see. Choose one in the menu, or press **Make one** and {Interpunct} makes a category only your staff and it can see. If a category's permissions are wrong for tickets, the panel says what's wrong and **Fix it** sets them.

### 2. Your staff
Pick the roles pinged when a member first writes in their ticket. Picking them also lets them see the category.

### 3. The button
Press **Post the button**, choose the channel where members ask for help, and write the button's text and the message above it. Members press it, and {Interpunct} answers them privately with a link to their new ticket. To change the message later, press **Change the button**: in the same channel, the message changes in place.

### 4. Try it
Press **Open a test ticket**, then close it with its Close button.

### Optional settings
All on the same panel:
- **Transcripts**: a channel that gets a copy of every message sent in tickets, with its files (or press **Make one**). A file that Discord marks as sensitive is left out, and the copy says so. A forum channel works too, beside it or instead: each ticket gets its own post there, named after the member, and the ticket's topic links to it.
- **When tickets close** holds the next two settings. The line under it says what they are now.
- **Close tickets nobody writes in**: after how long, and whether that's only tickets the member never wrote in, or any ticket nobody wrote in for that long. A warning comes first, with a **Keep open** button.
- How long a closed ticket's channel stays before it's deleted, whether members can close their own ticket, and whether they're told in a direct message. That message links back to the button, to open another ticket.
- **Welcome message**: what the ticket starts with.
- **Question before it opens**: members answer it in a form, and the answer starts the ticket.
- **Turn tickets off**, in the ⋯ menu beside **Open a test ticket**, removes every ticket setting after you confirm.

### Set up before the panel
A server that set up tickets with the old commands may have two more things. The panel says so under its status, and the ⋯ menu beside **Open a test ticket** stops each (and turns it back on):
- **An invitation message**: reacting to it opens a ticket, and it keeps working. To use only the button, post the button, then choose **Stop the reactions**.
- **A logs channel**: it gets a line, without a notification, when a ticket opens, closes or is reopened. **Stop the logs** stops it. The transcripts have every message.

### Multiple ticket types
Not yet. If you want this, ask in the [support server](https://interpunct.info/support).
`;

const mainPage = `## Tickets

Tickets give each member who asks for help their own private channel, which only they and your staff can see. A member clicks a button (or, on servers set up before the panel, reacts to an invitation message). {Interpunct} then creates a channel for them in a category you choose. When you're done, anyone in the ticket can close it.

### What members see
- They click the button, or react to the invitation message. {Interpunct} opens a channel named ticket-(their user ID); with a reaction, it removes their reaction.
- If you set a question, they answer it in a form first.
- The ticket starts with a mention of them, your welcome message (or a short one of {Interpunct}'s) and their answer, beside their avatar, with a Close button under it. If claiming is on, there's a Claim button too. A staff member presses it to say the ticket is theirs, and the first message then shows who claimed it.
- When they first write (or answer the question), {Interpunct} pings your staff roles in the ticket.
- Asking again while their ticket is open doesn't open a second one: {Interpunct} mentions them in the ticket they already have.
- When someone presses Close (or reacts 🗑️), {Interpunct} renames the channel to closing-… and says who closed it. The first message turns grey, with its buttons greyed out. It deletes the channel after the delete time (1 minute unless you change it). Until then, anyone in the ticket can press Reopen on that message to bring it back.

### Set it up
Open {Command|ticket}: choose the category, the staff, and post the button. The step-by-step guide: {LinkDocs|/help/ticket/setup}.

### Commands
{CmdSummary|ticket}

### Common problems
- Nothing happens when a member clicks the button or reacts: {Interpunct} couldn't create the channel. Discord doesn't let a bot copy an overwrite for a permission it doesn't have. Check that {Interpunct} has:
  - View Channel and Manage Channels in the ticket category
  - every permission that the category's overwrites turn on
- "The ticket category is full" → Discord allows 50 channels in a category. Delete old tickets, or choose another category in {Command|ticket}.
- Your staff can't see new tickets: turn on View Channel in the staff role's overwrite on the category. A ticket copies the category's permissions when it's created, so tickets opened before the change keep the old ones.
- New tickets start with {Interpunct}'s short welcome: write your own in {Command|ticket}.
- A ticket stays as closing-…: press Reopen on its closed message to keep it, or Close (or react 🗑️) again to delete it.
- Close or 🗑️ does nothing: they only work in channels of the ticket category whose names start with ticket- or closing-, and only while tickets are set up.
- To turn tickets off, choose **Turn tickets off** in the ⋯ menu of {Command|ticket}.
`;

export const en = defineCatalog({
	/** the guide pages (docs text) */
	docs: {
		setup: {
			title: "Ticket setup",
			summary:
				"Set up tickets step by step, from the category to the first test ticket.",
			short: setupPage,
		},
		main: {
			title: "Tickets",
			summary:
				"Let members open a private channel to talk to your staff.",
			short: mainPage,
		},
	},
	/** its part of /diagnose; `call` is /ticket */
	diagnose: (call: Text) =>
		md`### Tickets\n${call} says whether tickets work and what's missing.`,
	/** what the setup commands /ticket replaced answer (removed.ts) */
	removed: {
		// prettier-ignore
		what: md`Tickets are set up`,
		// prettier-ignore
		after: md` has every setting, posts the button members press, and opens a test ticket.`,
		/** `ticket logs`; `call` is /ticket */
		logs: (call: Text) =>
			md`Ticket logs are replaced by transcripts, which copy every message and file sent in a ticket. Choose a transcripts channel in ${call}.`,
	},
	/** a ticket channel's topic, after its mark; `creator` is their mention */
	topic: (creator: string): Plain => plain`${creator}'s ticket`,
	/** the topic of a ticket with a post in the transcripts forum; `post` is its mention */
	topicWithPost: (creator: string, post: string): Plain =>
		plain`${creator}'s ticket · transcript: ${post}`,
	/** the reasons the audit log shows ("Ticket closed by …") */
	audit: {
		closed: "Ticket closed",
		reopened: "Ticket reopened",
		writtenIn: "Ticket written in",
		answered: "Ticket question answered",
		/** the panel letting the staff see the category */
		staff: "Ticket staff, from /ticket",
		/** the panel's Fix it */
		fixed: "Ticket category permissions, from /ticket",
	},
	/** the logs channel's lines (set up before the panel) */
	logs: {
		/** "@member's ticket" */
		whose: (owner: Text) => md`${owner}'s ticket`,
		// prettier-ignore
		noOwner: md`A ticket with no owner`,
		opened: (creator: Text, channel: Text) =>
			md`🎫 ${creator} opened a ticket: ${channel}.`,
		closedBy: (whose: Text, closer: Text) =>
			md`🔒 ${whose} was closed by ${closer}.`,
		closedUnwritten: (whose: Text, duration: Plain | string) =>
			md`🔒 ${whose} closed because nothing was written in it for ${duration}.`,
		reopened: (whose: Text, by: Text) =>
			md`🔓 ${whose} was reopened by ${by}.`,
	},
	/** posted in the ticket when nobody wrote in it and it closes soon; `when` is a countdown */
	autocloseWarning: (creator: Text, when: Text) =>
		md`${creator}, this ticket closes ${when} because nothing has been written in it yet. Write a message to keep it open.`,
	/** the same when nobody wrote in it for `duration` (the autoclose for quiet tickets) */
	autocloseQuietWarning: (
		creator: Text,
		when: Text,
		duration: Plain | string,
	) =>
		md`${creator}, this ticket closes ${when} because nothing has been written in it for ${duration}. Write a message to keep it open.`,
	/** the warning's button, and the warning once it's pressed */
	keepOpen: {
		button: "Keep open",
		keptBy: (by: Text) => md`🔓 ${by} kept this ticket open.`,
	},
	/** closing a ticket (close.ts) */
	close: {
		/** `icon` is the error emoji */
		deleteFailed: (icon: Text) =>
			md`${icon} Couldn't delete this channel. Check that inter·punct has **Manage Channels** here.`,
		closeFailed: (icon: Text) => md`${icon} Couldn't close the ticket.`,
		/** the notice in the ticket: why, then when the channel goes */
		notice: (why: Text, when: Text) =>
			md`🔒 ${why} This channel is deleted ${when}.`,
		closedBy: (closer: Text) => md`Closed by ${closer}.`,
		closedUnwritten: (duration: Plain | string) =>
			md`Closed because nothing was written in it for ${duration}.`,
		reopen: "Reopen",
		creatorCantClose:
			"You can't close your own ticket once you've written in it.",
		/** the direct message to the member */
		dmClosedBy: (server: Plain, closer: Text) =>
			md`Your ticket on **${server}** was closed by ${closer}.`,
		dmClosedUnwritten: (server: Plain, duration: Plain | string) =>
			md`Your ticket on **${server}** closed because nothing was written in it for ${duration}.`,
		/** its link to the Open a ticket button */
		openAnother: "Open another ticket",
	},
	/** reopening a closed ticket (reopen.ts) */
	reopen: {
		openAlready: "This ticket is open already.",
		reopenedBy: (by: Text) => md`🔓 Reopened by ${by}.`,
	},
	/** Close and Claim on a ticket's first message (controls.ts) */
	controls: {
		notATicket: "This isn't a ticket anymore.",
		closingAlready: "This ticket is already closing.",
		claimingOff: "Claiming tickets is off on this server.",
		closing: "This ticket is closing.",
		ownTicket: "You can't claim your own ticket.",
		close: "Close",
		claim: "Claim",
	},
	/** the ticket's own messages (messages.ts) */
	messages: {
		/** the texts a server can change, when it hasn't ({Mention}, {Name}: the member) */
		alreadyOpen: "{Mention}, your ticket is here.",
		claimed: "📝 {Mention} is taking care of this ticket.",
		/** the first message when the server hasn't written a welcome message */
		// prettier-ignore
		defaultWelcome: md`Thanks for opening a ticket. Write what you need here and the staff will answer.`,
		/** the first message: the member on their own line, then the welcome message */
		welcome: (creator: Text, welcome: Text) => md`${creator}\n${welcome}`,
		/** the member's avatar beside it, for screen readers */
		avatar: "The member's avatar",
		/** the member's answer to the question, under it: the question, then the answer quoted */
		answer: (question: Text, answer: Text) =>
			md`**${question}**\n${answer}`,
		/** under the welcome message when transcripts are on */
		// prettier-ignore
		copied: md`-# Messages here are copied to the staff's transcripts.`,
		claimedBy: (claimer: Text) => md`-# 📝 Claimed by ${claimer}.`,
		/** above Close and Claim once it's closed: close.closedBy or close.closedUnwritten */
		closedLine: (why: Text) => md`-# 🔒 ${why}`,
		/** the staff ping: the staff roles, then the member */
		waiting: (roles: Text, creator: Text) =>
			md`${roles}, ${creator} is waiting for an answer here.`,
	},
	/** the copies in the transcripts channel (transcripts.ts) */
	transcripts: {
		/** the line above each copy: whose ticket, who wrote */
		label: (whose: Text, author: Text) => md`-# 🎫 ${whose} · ${author}`,
		/** a file's name, in code style */
		leftOut: (file: Text) =>
			md`-# ${file} left out: Discord marked it as sensitive.`,
		failed: (file: Text) => md`-# ${file} couldn't be copied.`,
		tooLarge: (file: Text, megabytes: number) =>
			md`-# ${file} is too large to copy (over ${megabytes} MB).`,
		/** a ticket's post in the transcripts forum: its title when the member's name isn't known, and its first message */
		noName: "Ticket",
		postStart: (creator: Text) =>
			md`🎫 ${creator}'s ticket. Every message sent in it is copied here.`,
	},
	/** opening a ticket (create.ts) */
	create: {
		/** the member's answer to the question, posted in the ticket */
		answer: (question: Text, creator: Text, answer: Text) =>
			md`**${question}** · ${creator}\n${answer}`,
		/** the answer's heading when the question was taken out meanwhile */
		// prettier-ignore
		theirAnswer: md`Their answer`,
		/** the question's form */
		formTitle: "Open a ticket",
		/** `ticket` is /ticket */
		notSetUp: (ticket: Text) =>
			md`Tickets aren't set up on this server. Admins can set them up with ${ticket}.`,
		// prettier-ignore
		full: md`The ticket category is full. Ask the staff to delete old tickets.`,
		missing: (ticket: Text) =>
			md`The ticket category is missing. Ask an admin to choose one in ${ticket}.`,
		openAlready: (channel: Text) =>
			md`You already have a ticket open: ${channel}.`,
		open: (channel: Text) => md`Your ticket is open: ${channel}.`,
	},
	/** what a stored ticket text may ping, when it's set (stored-text.ts) */
	storedText: {
		/** `what` is welcomeMessage */
		everyone: (what: Plain | string) =>
			md`To include @everyone or @here in ${what}, you need the **Mention Everyone** permission.`,
		unpinged: (roles: readonly Text[]) =>
			plural(roles.length, {
				one: md`${joinWith(roles, ", ")} isn't mentionable and you don't have the **Mention Everyone** permission, so it won't be pinged.`,
				other: md`${joinWith(roles, ", ")} aren't mentionable and you don't have the **Mention Everyone** permission, so they won't be pinged.`,
			}),
		welcomeMessage: "the welcome message",
	},
	/** the category's and the transcripts channel's problems, and making them (category.ts) */
	category: {
		// prettier-ignore
		deleted: md`⚠️ The ticket category was deleted. Choose another.`,
		everyoneSees: (category: Text) =>
			md`⚠️ Everyone can see ${category}, so everyone would see every ticket. In the category's permissions, turn off **View Channel** for @everyone.`,
		cantSend: (category: Text) =>
			md`⚠️ @everyone can't send messages in ${category}, so members couldn't write in their ticket. In the category's permissions, set **Send Messages** for @everyone to neutral.`,
		botNeeds: (category: Text) =>
			md`⚠️ inter·punct needs **View Channel** and **Manage Channels** in ${category} to make tickets. Turn them on for inter·punct's role in the category's permissions.`,
		transcripts: (channel: Text) =>
			md`⚠️ inter·punct can't send messages in ${channel}, so transcripts won't be copied there.`,
		/** a warning reply: the warning tone adds the sign */
		// prettier-ignore
		cantMake: md`Couldn't do that. inter·punct's role needs **Manage Channels** and **Manage Roles** in the server settings.`,
		/** the channels the panel makes */
		categoryName: "Tickets",
		transcriptsName: "ticket-transcripts",
		transcriptsTopic: "A copy of every message sent in tickets.",
	},
	/** Turn tickets off, and its confirmation (disable.ts) */
	disable: {
		// prettier-ignore
		off: md`Tickets are off.`,
		// prettier-ignore
		canceled: md`Canceled. Tickets are still on.`,
		question: "Turn tickets off?",
		detail: "Every ticket setting is removed. Ticket channels that are open now stay.",
		action: "Turn tickets off",
		/** "To turn tickets off yourself, use /ticket." */
		use: (ticket: Text) => md`use ${ticket}`,
		does: "turn tickets off",
		nothing: "tickets are still on",
	},
	/** the panel's forms (forms.ts) */
	forms: {
		welcome: {
			title: "Welcome message",
			label: "Welcome message",
			description:
				"Starts every ticket. {Name} is the member's name, {Mention} their mention. Or a design code.",
			placeholder:
				"Thanks for reaching out! Staff will be with you soon.",
		},
		question: {
			title: "Question before it opens",
			label: "Question",
			description:
				"Members answer it before their ticket opens. Leave it empty for no question.",
			placeholder: "What do you need help with?",
		},
		post: {
			/** the Open a ticket message's text when the server hasn't written one */
			text: "**Need help?** Press the button to open a private channel with the staff.",
			change: "Change the button",
			post: "Post the button",
			channel: "Channel",
			channelMoves:
				"Where members ask for help. In the channel it's in now, the message is updated.",
			channelNew: "Where members ask for help.",
			message: "Message",
			messageDescription: "Text, or a design code from the website.",
			button: "Button",
			/** the button's label when the server hasn't written one */
			label: "Open a ticket",
		},
	},
	/** the /ticket panel (panel.ts) */
	panel: {
		/** the settings area */
		area: {
			name: "Tickets",
		},
		/** /settings' line for it; `category` is its mention */
		summaryOn: (category: string): Plain => plain`On, in ${category}`,
		summaryOff: "Off",
		description:
			"Set up private channels where members talk to your staff.",
		/** the status under the heading, then what's left from before the panel */
		status: (lines: readonly Text[]) => joinWith(lines, "\n-# "),
		// prettier-ignore
		notSetUp: md`Not set up: choose a category.`,
		// prettier-ignore
		fixCategory: md`Members can't open tickets until the category is fixed.`,
		/** `link` is the button's message link */
		readyButton: (link: string, channel: Text) =>
			md`Ready: members open tickets with [the button](${new Text(link)}) in ${channel}.`,
		readyReactions: (channel: Text) =>
			md`Ready: members open tickets by reacting in ${channel}.`,
		// prettier-ignore
		almostReady: md`Almost ready: post the button.`,
		// prettier-ignore
		categoryHeading: md`**Category**\n-# New tickets are channels in it.`,
		chooseCategory: "Choose a category",
		/** under a deleted category's problem, or alone */
		// prettier-ignore
		makeCategory: (problem: Text | undefined) =>
			problem
				? md`${problem}\n-# Or make a new one that only your staff can see.`
				: md`-# Or make a new one that only your staff can see.`,
		makeOne: "Make one",
		fixIt: "Fix it",
		// prettier-ignore
		transcriptsHeading: md`**Transcripts**\n-# A copy of every message sent in tickets: in a channel, in a forum post for each ticket, or both.`,
		noTranscripts: "No transcripts",
		/** more than one text channel or forum chosen for the transcripts */
		// prettier-ignore
		oneOfEach: md`Choose one channel for the transcripts, one forum, or one of each.`,
		/** what keeps the bot from making posts in the transcripts forum */
		forumProblem: (forum: Text) =>
			md`⚠️ inter·punct can't make posts in ${forum}. Give it **View Channel**, **Send Messages** and **Send Messages in Threads** there.`,
		// prettier-ignore
		makeTranscripts: md`-# Or make a new one that only your staff can see.`,
		// prettier-ignore
		autocloseHeading: md`**Close tickets nobody writes in**`,
		never: "Never",
		/** under each time: only tickets the member never wrote in */
		onlyUnwrittenAbout: "If the member never wrote in it",
		/** the same times for any ticket nobody wrote in for that long */
		quietAfter: (duration: Plain | string): Plain =>
			plain`After ${duration} with no messages`,
		quietAbout: "Any ticket. Each message starts the time again.",
		after: (duration: Plain | string): Plain => plain`After ${duration}`,
		/** the closing settings' part, and its description: the values set */
		closingPart: "When tickets close",
		closingValues: (
			autoclose: Plain | string,
			deleteAfter: Plain | string,
			creatorCloses: boolean,
			dm: boolean,
		): Plain =>
			plain`${autoclose} · delete after ${deleteAfter} · ${creatorCloses ? "members can close theirs" : "only staff close"}${dm ? " · the member is told" : ""}`,
		/** the autoclose for tickets never written in, in the part's description */
		unwrittenAfter: (duration: Plain | string): Plain =>
			plain`Unwritten tickets close after ${duration}`,
		deleteAfterMinute: "Delete it after a minute",
		deleteAfter: (duration: Plain | string): Plain =>
			plain`Delete it after ${duration}`,
		closingNone: "Only staff close tickets, nobody is told",
		creatorCloses: "Members can close their own ticket",
		creatorClosesAbout: "Even after writing in it",
		dmOnClose: "Tell the member when it closes",
		dmOnCloseAbout: "In a direct message",
		/** the welcome message's section; `fancy`: it has a design */
		welcome: (fancy: boolean, body: Text) =>
			fancy
				? md`**Welcome message** ✨\n${body}`
				: md`**Welcome message**\n${body}`,
		noWelcome: (welcome: Text) =>
			md`-# None: tickets start with “${welcome}”`,
		/** under the welcome message: why it can't be posted, in sentences */
		welcomeProblem: (problems: Text) =>
			md`⚠️ ${problems} Until then, tickets start with the default welcome.`,
		/** after saving a welcome message that can't be posted: why, in sentences */
		welcomeKept: (problems: Text) =>
			md`${problems}\nSaved. Until that's fixed, tickets start with the default welcome.`,
		question: (body: Text) => md`**Question before it opens**\n${body}`,
		// prettier-ignore
		noQuestion: md`-# None.`,
		edit: "Edit",
		/** `link` is the message's link, which Discord shows as its channel and a message icon */
		invitationStopped: (link: string) =>
			md`Reacting to ${new Text(link)} no longer opens a ticket.`,
		invitation: (link: string) =>
			md`Reacting to ${new Text(link)} also opens a ticket.`,
		logsStopped: (channel: Text) =>
			md`${channel} no longer gets a line when a ticket opens or closes.`,
		logs: (channel: Text) =>
			md`${channel} gets a line when a ticket opens, closes or is reopened.`,
		reactionsOn: "Turn reactions back on",
		reactionsOff: "Stop the reactions",
		logsOn: "Turn logs back on",
		logsOff: "Stop the logs",
		changeButton: "Change the button",
		postButton: "Post the button",
		testTicket: "Open a test ticket",
		turnOff: "Turn tickets off",
		// prettier-ignore
		staffHeading: md`**Staff**\n-# Pinged when the member first writes in their ticket.`,
		nobodyPinged: "Nobody is pinged",
		/** the warnings about the staff roles' mentions */
		unpinged: (warnings: Text) =>
			md`${warnings} Turn on **Allow anyone to @mention this role** in the role's settings.`,
		testFull: (max: number) =>
			md`The ticket category is full. It has ${max} channels, Discord's limit. Delete old tickets or choose another category above.`,
		// prettier-ignore
		testGone: md`The ticket category was deleted. Choose another one above.`,
		testOpenAlready: (channel: Text) =>
			md`You already have a ticket open: ${channel}. Close it to open a test one.`,
		testOpen: (channel: Text) => md`Test ticket opened: ${channel}.`,
		cantSend: (channel: Text) =>
			md`inter·punct can't send messages in ${channel}. Give inter·punct's role **View Channel** and **Send Messages** there, then post it again.`,
		/** the Open a ticket form couldn't post its message: why, in sentences */
		notPosted: (problems: Text) =>
			md`${problems}\nNothing was posted. The form still has what you wrote.`,
		/** the panel's line about it, with why it can't be posted now (in sentences), if it can't */
		unposted: (problems: Text | undefined) =>
			problems
				? md`⚠️ The button's message isn't posted. ${problems}`
				: md`⚠️ The button's message isn't posted yet. Send its form again.`,
		/** `link` is the older message's link */
		postedToo: (channel: Text, old: Text, link: string) =>
			md`Posted in ${channel}. [The button](${new Text(link)}) in ${old} still works too.`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		tickets: typeof en;
	}
}
