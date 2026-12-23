// The framework's text in English: its replies, errors and labels, and how numbers,
// lists and times are written (`format`, which every area uses).

import {
	durationFormat,
	speedrunTimeFormat,
	uptimeFormat,
} from "../../lib/duration-format";
import { ordinal } from "../../lib/text";
import {
	defineCatalog,
	joinPlain,
	md,
	plain,
	pluralsOf,
	type Plain,
} from "./i18n";
import { Text } from "./markup";

const plural = pluralsOf("en");

export const en = defineCatalog({
	/**
	 * The docs' own words: help pages, usage errors. Discord markdown with the docs' helper
	 * calls (framework/docs/helpers.ts); their values are docs text, put in as they are.
	 */
	docs: {
		/** a usage line, in an answer or on a help page */
		usage: (usage: Plain): Plain => plain`Usage: ${usage}`,
		/** a usage error's usage line, in small print under what went wrong */
		usageSmall: (usage: Plain): Plain => plain`-# Usage: ${usage}`,
		/** a help page's list of what a command needs */
		permissions: (needs: Plain): Plain => plain`Permissions: ${needs}`,
		/** a usage error's example, in small print: the command typed, in a code span */
		forExample: (typed: string): Plain =>
			plain`-# For example: \`${typed}\``,
		/** the button under an error that opens the command's help page privately */
		help: "Help",
		/** the link to a command's help page under a usage error, where a button can't go */
		helpLink: (name: string, url: string): Plain =>
			plain`-# [Help: ${name}](<${url}>)`,
		/** a usage error whose arguments parsed but left words over */
		extraArguments:
			"There's more after the last option than the command takes.",
		/** the heading of a command page's examples, in Discord */
		examplesHeading: "### Examples",
		/** under an error page: its main page */
		moreInfo: (path: string): Plain =>
			plain`More info:\n{LinkSummary|${path}}`,
		/** under an error answer taken from a docs page: the page on the website */
		moreInfoLink: (url: string): Plain => plain`-# [More info](<${url}>)`,
	},
	/**
	 * What the docs' helpers write themselves (docs/helpers.ts): their values are docs
	 * text, already as it goes where it is shown.
	 */
	render: {
		/** {Example}: what the member types */
		you: (typed: string): Plain => plain`**you**: ${typed}`,
		/** {Screenshot}: a link */
		screenshotLink: (url: string): Plain => plain`screenshot: <${url}>`,
	},
	/** the website's own words (src/bot/site/): Markdown and HTML */
	site: {
		/** where a page's settings are in Discord: /settings → its area */
		inDiscord: (settings: string, area: string): Plain =>
			plain`**In Discord:** ${settings} → ${area}`,
		/** after a command's usage when it has no slash form */
		textCommandOnly: "text command only",
		/** a command page's list of what it needs */
		permissions: (needs: string): Plain => plain`**Permissions:** ${needs}`,
		fun: "A fun command: server admins can turn these off in `/settings` → General.",
		textOnly: "Text command only (it needs the message).",
		/** a command page's slash options, a table row each */
		options: (rows: string): Plain =>
			plain`## Options\n\n| option | required? | description |\n|---|---|---|\n${rows}`,
		required: "required",
		optional: "optional",
		/** the home page's buttons and headings */
		home: {
			add: "Add to your server",
			start: "Getting started",
			topics: "What it does",
			example: "See it work",
			links: "Links",
		},
		/** a topic page's example of its main command, linked to the command's page */
		topicExample: (command: string): Plain => plain`## Example: ${command}`,
		/** a command page's examples */
		examples: (examples: string): Plain =>
			plain`## Examples\n\n${examples}`,
		/** the page of every slash command, a table row each */
		slashCommands: (rows: string): Plain =>
			plain`Every slash command inter·punct registers, as Discord shows them.\n\n| command | description |\n|---|---|\n${rows}`,
		slashCommandsTitle: "All slash commands",
		slashCommandsDescription: "Every slash command inter·punct registers",
		/** a placeholder's tooltip: required, optional */
		fillThisIn: "fill this in",
		optionalTip: "optional",
		/** the sidebar's labels */
		sidebar: {
			home: "home",
			customCommands: "custom commands",
			overview: "overview",
			gettingStarted: "getting started",
			allSlashCommands: "all slash commands",
			help: "help",
			more: "more",
		},
	},
	/** the bot's status: "Watching /help · 1,234 servers" */
	activity: (servers: number): Plain =>
		plural(servers, {
			one: plain`/help · 1 server`,
			other: plain`/help · ${servers.toLocaleString("en-US")} servers`,
		}),
	/** errors (errors.ts): the error marker goes before them */
	errors: {
		/** an error the bot didn't expect, with the report's code */
		internal: (code: string) =>
			md`Something went wrong on inter·punct's side, and it couldn't finish that. Try again in a minute. If it happens again, tell the support server this code: \`${code}\`. [Support server](<https://interpunct.info/support>)`,
		/** Discord refused a call for a missing permission */
		missingPermissions: (code: string) =>
			md`Discord refused inter·punct a permission it needed for that. Check inter·punct's role permissions in this channel and the channel's own permissions, then try again. If it happens again, tell the support server this code: \`${code}\`. [Support server](<https://interpunct.info/support>)`,
		/** an interaction answered too late to open a form */
		// a template without values: prettier would format it as Markdown
		// prettier-ignore
		tooSlow: md`That took too long. Try again.`,
	},
	/** what a command, route or element needs (requires.ts) */
	requires: {
		/** the permissions' names, as Discord shows them */
		permissions: {
			manage_server: "Manage Server",
			manage_channels: "Manage Channels",
			manage_roles: "Manage Roles",
			manage_emoji: "Manage Expressions",
			manage_messages: "Manage Messages",
			manage_messages_here: "Manage Messages",
			ban_members: "Ban Members",
			use_external_emojis: "Use External Emojis",
		},
		/** a help page's list of what a command needs (docs text) */
		words: {
			botOwner: "Bot owner only.",
			youNeed: (permission: Plain): Plain =>
				plain`You need ${permission}.`,
			youNeedInChannel: (permission: Plain): Plain =>
				plain`You need ${permission} in the channel.`,
			botNeeds: (permission: Plain): Plain =>
				plain`inter·punct needs ${permission}.`,
		},
		/** what a denial says the member tried, without a command: "to do that" */
		doThat: "do that",
		/** what a denial says the member tried: "use /purge" */
		use: (command: Text) => md`use ${command}`,
		funOff: (settings: Text) =>
			md`Fun commands and games are turned off on this server. A server admin can turn them on in ${settings} → General.`,
		serverOnly: (action: Text) =>
			md`You can only ${action} in a server, not in DMs.`,
		ownerOnly: (action: Text) =>
			md`Only inter·punct's owner can ${action}.`,
		botNeedsInServer: (permission: Plain, action: Text) =>
			md`inter·punct needs the **${permission}** permission in this server to ${action}. Give it to inter·punct's role in Server Settings → Roles, then try again.`,
		botNeedsHere: (permission: Plain, action: Text) =>
			md`inter·punct needs the **${permission}** permission in this channel to ${action}. Give it to inter·punct's role in the channel's permissions, then try again.`,
		botNeedsIn: (permission: Plain, channel: Text, action: Text) =>
			md`inter·punct needs the **${permission}** permission in ${channel} to ${action}. Give it to inter·punct's role in the channel's permissions, then try again.`,
		youNeed: (permission: Plain, action: Text) =>
			md`You need the **${permission}** permission to ${action}.`,
		youNeedHere: (permission: Plain, action: Text) =>
			md`You need the **${permission}** permission in this channel to ${action}.`,
		youNeedIn: (permission: Plain, channel: Text, action: Text) =>
			md`You need the **${permission}** permission in ${channel} to ${action}.`,
		/** a permission's name in a list of them (botManagerRole's) */
		permissionBold: (permission: Plain) => md`**${permission}**`,
		/**
		 * a member with the server's old bot manager role, which no longer gives access;
		 * `permissions`: what they lack, as a list of permissionBold
		 */
		botManagerRole: (role: Text, permissions: Text, action: Text) =>
			md`inter·punct's bot manager role was removed, so ${role} no longer lets you ${action}. You need ${permissions} now. A server admin gives permissions to roles in Server Settings → Roles.`,
		/** why the bot can't post in a channel: sentences, the last without its full stop */
		// a template without values: prettier would format it as Markdown
		// prettier-ignore
		channelGone: md`That channel is gone. Choose another channel`,
		notTextChannel: (channel: Text) =>
			md`${channel} isn't a text channel. Choose another channel`,
		cantSee: (channel: Text) =>
			md`inter·punct can't see ${channel}. Give it **View Channel** and **Send Messages** there, or choose another channel`,
		cantSend: (channel: Text) =>
			md`inter·punct can't send messages in ${channel}. Give it **Send Messages** there, or choose another channel`,
		/**
		 * a command that posts or reads messages in its channel itself (not its answer, which
		 * needs no permission), where the bot can't see the channel
		 */
		// a template without values: prettier would format it as Markdown
		// prettier-ignore
		cantSeeThisChannel: md`This needs inter·punct to see this channel, and it can't. Give inter·punct's role the **View Channel** permission in this channel's permissions, then try again.`,
		/** as cantSeeThisChannel, for a command that posts its own messages in the channel */
		// prettier-ignore
		cantSendThisChannel: md`This needs inter·punct to send messages in this channel, and it can't. Give inter·punct's role the **View Channel** and **Send Messages** permissions in this channel's permissions, then try again.`,
		/** why the member may not have the bot post or change a channel: without a full stop */
		youCantSend: (channel: Text) =>
			md`You can't send messages in ${channel}, so inter·punct won't post there for you. Choose another channel`,
		youCantManage: (channel: Text) =>
			md`You can't see ${channel} or manage its permissions, so inter·punct won't change them for you`,
	},
	/** what an argument error shows: before its docs page's summary, or without a page (args/) */
	args: {
		/**
		 * a required argument the message stops before: "The message count is missing.",
		 * followed on the same line by what it takes
		 */
		missing: (label: Plain | string): Plain =>
			plain`The ${label} is missing.`,
		/** "no attachment given": a kind with no docs page */
		noneGiven: (kind: string): Plain => plain`no ${kind} given`,
		/**
		 * a word where an argument written after its keyword was expected (`purge 3 4`): the
		 * word, and the keyword
		 */
		notUnderstood: (got: string, keyword: string): Plain =>
			got
				? plain`"${got}" isn't understood here. If it's meant for ${keyword}, write ${keyword} before it`
				: plain`Write ${keyword} before it`,
		/** one of a few words: what was typed */
		expectedOneOfGot: (values: string, got: string): Plain =>
			plain`Expected ${values}, got ${got}`,
	},
	/**
	 * answers to presses and commands inter·punct can't act on (elements, interactions,
	 * menu): what happened, then the command that gives a new one, where it's known
	 */
	stale: {
		/** a stored element's row is gone, from an element that doesn't name its command */
		buttonsGone:
			"These buttons stopped working because nobody used them for 90 days.",
		buttonsGoneUse: (command: Text) =>
			md`These buttons stopped working because nobody used them for 90 days. To get new ones, use ${command}.`,
		/** Keep editing on a form that is gone, or a form no handler takes */
		oldForm:
			"This form is out of date. Open it again from its button or command.",
		/** under a refused form's answer: opens the form again with what was typed */
		keepEditing: "Keep editing",
		/** a press that can't act and can't redraw the message, with no command to name */
		inactive:
			"This message is out of date, and inter·punct couldn't update it.",
		inactiveUse: (command: Text) =>
			md`This message is out of date, and inter·punct couldn't update it. To get a new one, use ${command}.`,
		/** under a stale press's answer: opens the element's first page as a new private message */
		openNew: "Open a new one",
		/** a retired element's press, then where it went */
		newHome: (now: Text) => md`These buttons have a new home. ${now}`,
		/** a button inter·punct no longer has */
		goneButton: (help: Text) =>
			md`This button doesn't exist anymore. To see the commands, use ${help}.`,
		/** a slash command that was removed */
		goneCommand: (help: Text) =>
			md`This command no longer exists. To see the commands, use ${help}.`,
		/** someone else's press: "Only @a can change this panel." */
		onlyFor: (who: Text, what: Plain | string) =>
			md`Only ${who} can ${what}.`,
	},
	/** context menu commands (right-click, Apps; menu.ts) */
	menu: {
		messageGone: "Couldn't find that message.",
		/** a message or user command, named in a denial ("to use **Save as reply**") */
		named: (name: string) => md`**${name}**`,
		/** a button of a menu the bot posted before its message commands were separate */
		actionGone: "That action is no longer available.",
		messageGoneNow: "That message isn't there anymore.",
	},
	/** confirmations of destructive actions (asking.ts) */
	asking: {
		/** with what is kept, or other facts that help decide */
		confirmWithDetail: (question: Text, detail: Text) =>
			md`**${question}**\n${detail} You can't undo this.\n-# **Don't ask again** does it now, and next time does it without asking.`,
		dontAskAgain: "Don't ask again",
		cancel: "Cancel",
		/** someone else's press: "Only @a can answer this." */
		answerThis: "answer this",
		/** after it: how to do it yourself ("delete messages", "use /purge") */
		yourself: (does: Plain | string, use: Text) =>
			md`To ${does} yourself, ${use}.`,
		/** under the question: when it can't be answered anymore (a relative timestamp) */
		expires: (when: Text) => md`-# Expires ${when}`,
		/** an expired confirmation: how long it lasted, what it didn't do, how to ask again */
		expired: (duration: Plain, nothing: Plain | string, use: Text) =>
			md`This confirmation expired after ${duration}, so ${nothing}. To try again, ${use}.`,
	},
	/** lists of cards (card-list.ts) */
	cardList: {
		/** a list with nothing in it: "No ranks yet." (`things` in the plural) */
		empty: (things: Plain | string): Plain => plain`No ${things} yet.`,
		/** a jump option for a page, past 25 items, and the items it holds under it */
		pageOption: (page: number): Plain => plain`Page ${page}`,
		range: (first: Plain | string, last: Plain | string): Plain =>
			plain`${first} to ${last}`,
	},
	/** paged lists (paging.ts) */
	paging: {
		previous: "Previous",
		next: "Next",
		page: (page: number, pages: number): Plain =>
			plain`Page ${page} of ${pages}`,
	},
	/** a settings panel's draft (drafts.ts) */
	drafts: {
		/** the item a press was for is gone: "That rule was deleted already." */
		deletedAlready: (what: Plain | string) =>
			md`That ${what} was deleted already.`,
		/** the time menu's last option, which opens a form */
		customTime: "Custom…",
		customTimeHint: (example: Plain | string): Plain =>
			plain`Type a time, like ${example}`,
	},
	/** an emoji menu's last option and the form it opens (emoji-menu.ts) */
	emojiMenu: {
		type: "Type an emoji…",
		typeHint: "Any emoji, or one of this server's by name",
		/** the server has more emojis than the menu lists */
		unlisted: (n: number): Plain =>
			plural(n, {
				one: plain`${n} more of this server's isn't listed. Type it`,
				other: plain`${n} more of this server's aren't listed. Type one`,
			}),
		form: {
			title: "Emoji",
			label: "Emoji",
			description:
				"An emoji like 🏆, or one of this server's: :name: or the emoji itself.",
			placeholder: "🏆",
		},
		notAnEmoji: (typed: Text) =>
			md`${typed} isn't an emoji or the name of one of this server's emojis.`,
		notThisServer: (typed: Text) =>
			md`${typed} isn't one of this server's emojis. inter·punct can only use this server's own, or emojis like 🏆.`,
	},
	/** a message too long to post (fill-member.ts) */
	tooLong: (max: number, length: number) =>
		md`That's too long. A message holds ${max} characters, and this one comes to ${length}.`,
	/** designs (design/): what's wrong with one, and the hint under a message box */
	design: {
		/** the bot's own blocks a design can place, as the editor names them */
		blocks: {
			answer: "Question's answer",
			ticket: "Close and Claim",
			rank: "Rank menu",
			open: "Open a ticket",
			buttons: "Role buttons",
			row: "inter·punct's buttons",
		},
		empty: "That design has nothing in it.",
		noText: "That design has no text or pictures.",
		tooManyParts: (max: number): Plain =>
			plain`That design has more than ${max} parts.`,
		pictureNoAddress: "A picture in that design has no web address.",
		buttonNoAddress: "A button in that design has no web address.",
		pictureNotPosted:
			"Pictures in a design have to be posted in Discord first. Post the picture in any channel, then use its Copy Media Link (on a phone: hold it, Share, Copy Link).",
		notText: "A section in that design has something that isn't text.",
		tooMuchText: (max: number): Plain =>
			plain`That design has more than ${max} characters of text.`,
		notAPart: "That design has something that isn't a part.",
		onlyLinkButtons:
			"Buttons in a design can only be links, or inter·punct's own blocks from the editor. inter·punct doesn't know what another button would do.",
		noLabel: "A link button in that design has no label.",
		sectionTexts: (max: number): Plain =>
			plain`A section in that design needs 1 to ${max} texts.`,
		unknownBlock:
			"That design has a block of inter·punct's that this version doesn't know.",
		rowButtons: (max: number): Plain =>
			plain`A row in that design needs 1 to ${max} buttons.`,
		galleryPictures: (max: number): Plain =>
			plain`A gallery in that design needs 1 to ${max} pictures.`,
		boxInBox: "A box in that design has another box in it.",
		unknownPart:
			"That design has a part inter·punct can't show (only text, sections, pictures, separators, boxes and link buttons).",
		brokenCode:
			"That design code is cut short or changed. Copy it from the website again.",
		/** a block of the bot's that the message has no part for */
		strayBlock: (block: Plain | string) =>
			md`The **${block}** block in that design isn't part of this message. Take it out in the editor.`,
		/** the editor link's words in the hint */
		openInEditor: "open it in the editor on the website",
		/** the hint under a message box that takes a design code */
		hint: (editor: Text) =>
			md`-# To make it fancy (boxes, pictures, link buttons), ${editor}, press **Copy design code**, and paste the code in the box above. For a picture: post it in Discord, then **Copy Media Link** from its menu (on a phone: hold it, **Share**, **Copy Link**) and paste that in the editor.`,
	},
	/** what an old command name answers (notices.ts) */
	notices: {
		/** "`what` in one place now: /cmd`after`" */
		inOnePlace: (what: Text, call: Text, after: Text) =>
			md`${what} in one place now: ${call}${after}`,
		/** a command a redesign replaced; `old` is the name as typed, in code style */
		moved: (old: Text, now: Text) => md`${old} has a new home. ${now}`,
		/** a command whose feature is gone */
		retired: (old: Text, instead: Text) =>
			md`${old} isn't a command anymore. ${instead}`,
	},
	/** the button at the top of a settings area's page that goes back to /settings */
	allSettings: "‹ All settings",
	/** a settings area from elsewhere (settings-area.ts): its Open button, and the denial's action */
	areas: {
		open: (name: Plain | string): Plain => plain`Open ${name}`,
		openAction: (name: Plain | string): Plain => plain`open ${name}`,
	},
	format: {
		/** the plural chooser: plural(n, { one: …, other: … }) */
		plural,
		/** 1,000 */
		number: (n: number): Plain => plain`${n.toLocaleString("en-US")}`,
		/** "1 hour, 1 minute, 1 second": the largest three units */
		duration: (ms: number): Plain => plain`${durationFormat(ms)}`,
		/** a speedrun.com run time in seconds: "1h:02m:03.250s" */
		runTime: (seconds: number): Plain =>
			plain`${speedrunTimeFormat(seconds)}`,
		/** the bot's uptime: "2 days, 3h:04m:5.000s" */
		uptime: (ms: number): Plain => plain`${uptimeFormat(ms)}`,
		/** "a", "a and b", "a, b, and c" ("or": "a, b, or c"); `empty` for none */
		list: (
			items: readonly (Plain | string)[],
			joiner: "and" | "or",
			empty = "",
		): Plain => {
			if (!items.length) return plain`${empty}`;
			if (items.length <= 2) return joinPlain(items, ` ${joiner} `);
			const last = items.length - 1;
			return joinPlain(
				items.map((a, i) => (i === last ? plain`${joiner} ${a}` : a)),
				", ",
			);
		},
		/** a list of markdown (mentions, emojis): "a, b, and c", with every item's pings */
		listText: (items: readonly Text[], joiner: "and" | "or"): Text => {
			const [first, ...rest] = items;
			const last = rest.pop();
			if (!first) return new Text("");
			if (!last) return first;
			if (!rest.length)
				return joiner === "and"
					? md`${first} and ${last}`
					: md`${first} or ${last}`;
			const head = rest.reduce((a, b) => md`${a}, ${b}`, first);
			return joiner === "and"
				? md`${head}, and ${last}`
				: md`${head}, or ${last}`;
		},
		/** a sentence ended: a text that leaves its full stop to the place it goes */
		sentence: (text: Text) => md`${text}.`,
		/** 1st, 2nd, 3rd, 4th */
		ordinal: (n: number): Plain => plain`${ordinal(n)}`,
		/**
		 * An audit log entry's reason: what was done and by whom ("Set by Alice (123)").
		 * The audit log shows text as it is, so a mention would show as `<@123>`.
		 */
		auditReason: (
			done: Plain | string,
			by: { id: string; name?: string },
		): Plain =>
			by.name
				? plain`${done} by ${by.name} (${by.id})`
				: plain`${done} by ${by.id}`,
	},
});
