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
		/** a help page's list of what a command needs */
		permissions: (needs: Plain): Plain => plain`Permissions: ${needs}`,
		/** a usage error's example: the command typed, in a code span */
		forExample: (typed: string): Plain => plain`For example: \`${typed}\``,
		/** the link to a command's help page under a usage error */
		helpLink: (name: string, url: string): Plain =>
			plain`[Help: ${name}](<${url}>)`,
		/** a command's usage as its error answer, with a link to its page */
		usageWithLink: (usage: Plain, link: string): Plain =>
			plain`Usage: ${usage} (${link})`,
		/** a usage error whose arguments parsed but left words over */
		extraArguments: "There's more after the last option than I can use.",
		/** an error page's heading */
		errorTitle: "## Error",
		/** under an error page: its main page */
		moreInfo: (path: string): Plain =>
			plain`More info: {LinkSummary|${path}}`,
		/** under an error answer quoted from a docs page */
		moreInfoQuote: (link: string): Plain => plain`> More Info: ${link}`,
	},
	/**
	 * What the docs' helpers write themselves (docs/helpers.ts): their values are docs
	 * text, already as it goes where it is shown.
	 */
	render: {
		/** {Duration} in a help page */
		duration: "duration eg. 10h 5min",
		/** {Duration} in plain text (a slash description) */
		durationPlain: "duration, e.g. 10h 5min",
		/** {Duration} on the website: a placeholder */
		durationSite: "duration",
		/** a link to a page or command that has no page */
		noHelpPage: "(no help page)",
		/** {Example}: what the member types */
		you: (typed: string): Plain => plain`**you**: ${typed}`,
		/** {Screenshot} in Discord: a link */
		screenshotLink: (url: string): Plain => plain`screenshot: <${url}>`,
		/** {Screenshot} in Markdown: the picture */
		screenshotImage: (url: string): Plain => plain`![screenshot](${url})`,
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
		/** a command page's examples */
		examples: (examples: string): Plain =>
			plain`## Examples\n\n${examples}`,
		/** the page of every slash command, a table row each */
		slashCommands: (rows: string): Plain =>
			plain`Every slash command inter·punct registers, as Discord shows them.\n\n| command | description |\n|---|---|\n${rows}`,
		slashCommandsTitle: "All slash commands",
		slashCommandsDescription: "Every slash command inter·punct registers",
		/** a screenshot's alt text */
		screenshot: "screenshot",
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
	/** the bot's status: "Playing …" */
	activity: (servers: number): Plain => plain`ip!help on ${servers} servers`,
	/** errors (errors.ts): the error marker goes before them */
	errors: {
		/** an error the bot didn't expect, with the report's code */
		internal: (code: string) =>
			md`Something went wrong on my side, and I couldn't finish that. Try again in a minute. If it happens again, tell the support server this code: \`${code}\`. [Support server](<https://interpunct.info/support>)`,
		/** Discord refused a call for a missing permission */
		missingPermissions: (code: string) =>
			md`Discord refused me a permission I needed for that. Check my role's permissions in this channel and the channel's own permissions, then try again. If it happens again, tell the support server this code: \`${code}\`. [Support server](<https://interpunct.info/support>)`,
		/** an interaction answered too late to open a form */
		// a template without values: prettier would format it as Markdown
		// prettier-ignore
		tooSlow: md`That took too long. Please try again.`,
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
			add_reactions: "Add Reactions",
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
		ownerOnly: (action: Text) => md`Only the bot's owner can ${action}.`,
		// a template without values: prettier would format it as Markdown
		// prettier-ignore
		textOnly: md`This only works as a text command.`,
		textOnlyType: (typed: Text) =>
			md`This only works as a text command. Type ${typed} instead.`,
		botNeedsInServer: (permission: Plain, action: Text) =>
			md`I need the **${permission}** permission in this server to ${action}. Give it to my role in Server Settings → Roles, then try again.`,
		botNeedsHere: (permission: Plain, action: Text) =>
			md`I need the **${permission}** permission in this channel to ${action}. Give it to my role in the channel's permissions, then try again.`,
		botNeedsIn: (permission: Plain, channel: Text, action: Text) =>
			md`I need the **${permission}** permission in ${channel} to ${action}. Give it to my role in the channel's permissions, then try again.`,
		youNeed: (permission: Plain, action: Text) =>
			md`You need the **${permission}** permission to ${action}.`,
		youNeedHere: (permission: Plain, action: Text) =>
			md`You need the **${permission}** permission in this channel to ${action}.`,
		/** a member with the old bot manager role, which doesn't count */
		botManagerRole: (role: Text, action: Text) =>
			md`You need the **Manage Server** permission to ${action}. The ${role} role doesn't count anymore, because I no longer have a bot manager role. A server admin can give Manage Server to a role in Server Settings → Roles.`,
		/** why the bot can't post in a channel: sentences without their full stop */
		// a template without values: prettier would format it as Markdown
		// prettier-ignore
		channelGone: md`That channel is gone: choose another channel`,
		notTextChannel: (channel: Text) =>
			md`${channel} isn't a text channel: choose another channel`,
		cantSee: (channel: Text) =>
			md`I can't see ${channel}: give me **View Channel** and **Send Messages** there, or choose another channel`,
		cantSend: (channel: Text) =>
			md`I can't send messages in ${channel}: give me **Send Messages** there, or choose another channel`,
		/** why the member may not have the bot post or change a channel: without a full stop */
		youCantSend: (channel: Text) =>
			md`You can't send messages in ${channel}, so I won't post there for you: choose another channel`,
		youCantManage: (channel: Text) =>
			md`You can't see ${channel} or manage its permissions, so I won't change them for you`,
	},
	/**
	 * Why an argument didn't parse (args/): a short reason (shown as a sentence), and what
	 * explains it. Their values are markdown or plain text as the docs text shows them.
	 */
	args: {
		/** "no role given" */
		noneGiven: (kind: string): Plain => plain`no ${kind} given`,
		/** "expected ->", "expected on | off" */
		expected: (what: string): Plain => plain`expected ${what}`,
		/** one of a few words: "Expected on | off" */
		expectedOneOf: (values: string): Plain => plain`Expected ${values}`,
		expectedOneOfGot: (values: string, got: string): Plain =>
			plain`Expected ${values}, got ${got}`,
		channelKind: "this kind of channel can't be used here",
		thread: "threads can't be used here",
		otherServer: "that message is on a different server",
		channelNotFound: "channel not found",
		cantFindChannel: (channel: string): Plain =>
			plain`I could not find the channel ${channel}. Maybe I don't have permission to view it?`,
		messageNotFound: "message not found",
		cantFindMessage: (channel: string): Plain =>
			plain`I could not find the message you linked in ${channel}. Maybe I don't have permission to view it? Make sure I have permission to Read Messages and View Message History.`,
		similarRoles: "several roles have similar names",
		sameRoles: "several roles have this name",
		/** the roles found, one quoted line */
		similarRolesFound: (
			n: number,
			name: string,
			roles: readonly string[],
		): Plain =>
			plain`There are ${n} roles with names similar to ${name}. Either be more specific or use a Role ID.\n> ${roles.join(", ")}`,
		sameRolesFound: (
			n: number,
			name: string,
			roles: readonly string[],
		): Plain =>
			plain`There are ${n} roles named ${name}. Either rename the others or use a Role ID.\n> ${roles.join(", ")}`,
	},
	/** answers to presses and commands the bot can't act on (elements, interactions, menu) */
	stale: {
		/** a stored element's row is gone */
		buttonsGone:
			"These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
		buttonsGoneUse: (command: Text) =>
			md`These buttons stopped working because nobody used them for 90 days. To get new ones, use ${command}.`,
		/** a form whose draft is gone or someone else's */
		oldForm:
			"This form is out of date. Press the button on the message again to open a new one.",
		/** a press that can't act and can't redraw the message */
		inactive:
			"This message is out of date, and I couldn't update it. Use the command again to get a new one.",
		/** under a refused form's answer: opens the form again with what was typed */
		keepEditing: "Keep editing",
		/** a retired element's press, then where it went */
		newHome: (now: Text) => md`These buttons have a new home. ${now}`,
		/** a button the bot no longer has */
		goneButton:
			"I don't have this button anymore, so it does nothing. Use the command again to get new buttons.",
		/** a form no handler takes */
		expiredForm:
			"This form is out of date. Open it again from its button or command.",
		/** a slash command that was removed */
		goneCommand: (help: Text) =>
			md`This command no longer exists. To see the commands, use ${help}.`,
		/** a command in a channel the bot can't see */
		// a template without values: prettier would format it as Markdown
		// prettier-ignore
		cantSeeChannel: md`I can't see this channel, so I can't answer here. Give my role the **View Channel** permission in this channel's permissions, then try again.`,
		/** a command or press in DMs that only works in a server */
		serverOnly:
			"This only works in a server. Use it in a server channel where I am.",
		/** someone else's press: "Only @a can change this panel." */
		onlyFor: (who: Text, what: Plain | string) =>
			md`Only ${who} can ${what}.`,
	},
	/** the message menu (Apps → inter·punct, menu.ts) */
	menu: {
		messageGone: "I can't find that message.",
		nothingToDo: "There's nothing I can do with this message.",
		/** the menu's question; `link` is the message's link */
		whatToDo: (link: string) => md`What do you want to do with ${link}?`,
		actionGone: "That action is no longer available.",
		messageGoneNow: "I can't find that message any more.",
	},
	/** confirmations of destructive actions (asking.ts) */
	asking: {
		confirm: (question: Text) =>
			md`**${question}**\nYou can't undo this.\n-# **Don't ask again** does it now, and next time does it without asking.`,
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
		/** an expired confirmation: how long it lasted, what it didn't do, how to ask again */
		expired: (duration: Plain, nothing: Plain | string, use: Text) =>
			md`This confirmation expired after ${duration}, so ${nothing}. To try again, ${use}.`,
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
	/** a message too long to post with {Mention} and {Name} filled in (fill-member.ts) */
	tooLong: (max: number, length: number) =>
		md`That's too long: a message holds ${max} characters, and this one comes to ${length}. Shorten it.`,
	tooLongFilled: (max: number, length: number) =>
		md`That's too long: a message holds ${max} characters, and this one comes to ${length} with {Mention} and {Name} filled in. Shorten it.`,
	/** a file Discord marked as sensitive whose name it didn't give */
	unnamedFile: "a file",
	/** designs (design/): what's wrong with one, and the hint under a message box */
	design: {
		/** the bot's own blocks a design can place, as the editor names them */
		blocks: {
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
			"Pictures in a design have to be posted in Discord first: post the picture in any channel, then use its Copy Media Link (on a phone: hold it, Share, Copy Link).",
		notText: "A section in that design has something that isn't text.",
		tooMuchText: (max: number): Plain =>
			plain`That design has more than ${max} characters of text.`,
		notAPart: "That design has something that isn't a part.",
		onlyLinkButtons:
			"Buttons in a design can only be links, or inter·punct's own blocks from the editor: the bot doesn't know what another button would do.",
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
			"That design has a part the bot can't show (only text, sections, pictures, separators, boxes and link buttons).",
		brokenCode:
			"That design code is cut short or changed: copy it from the website again.",
		/** a block of the bot's that the message has no part for */
		strayBlock: (block: Plain | string) =>
			md`The **${block}** block in that design isn't part of this message: take it out in the editor.`,
		/** the editor link's words in the hint */
		openInEditor: "open it in the editor on the website",
		/** the hint under a message box that takes a design code */
		hint: (editor: Text) =>
			md`-# To make it fancy (boxes, pictures, link buttons): ${editor}, press **Copy design code**, and paste the code in the box above. For a picture: post it in Discord, then **Copy Media Link** from its menu (on a phone: hold it, **Share**, **Copy Link**) and paste that in the editor.`,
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
