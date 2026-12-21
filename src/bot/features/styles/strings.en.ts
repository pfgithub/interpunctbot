// The styles feature's text in English (plans/framework.md, "Text and locales").

import {
	defineCatalog,
	type Plain,
	md,
	plain,
	pluralsOf,
} from "../../framework/i18n";
import type { Text } from "../../framework/markup";

const plural = pluralsOf("en");

/**
 * The words of a long message: filler paragraphs, cut at a word to fit in `room`
 * characters (plain prose: escaping leaves it as it is).
 */
function longText(room: number): Text {
	const sentence =
		"This paragraph is filler that shows how a long message wraps, how far apart its lines are, and where Discord puts the edges of the text. ";
	const paragraph = sentence.repeat(4).trim();
	let text = [paragraph, paragraph, paragraph, paragraph].join("\n\n");
	const end = " The end.";
	if (text.length + end.length > room)
		text = text.slice(0, text.lastIndexOf(" ", room - end.length));
	return md`${text + end}`;
}

export const en = defineCatalog({
	/** `ip!styles` (index.ts) */
	command: {
		/** docs text */
		description:
			"Post one sample of each kind of message, button and layout, to compare how Discord shows them.",
		extendedDescription:
			"Without a topic, {Interpunct} lists the topics. With one, it lists that topic's samples, and with a sample's number it posts that sample in the channel, labelled with what it shows: one message for each command. The buttons on the samples work. With the errors topic, an error kind shows that error as the reply to the command.",
		examples: ["styles", "styles embeds", "styles embeds 2"],
		onlyErrorsTakesKind: "Only the errors topic takes an error kind.",
		/** the first line of the list of topics */
		listHeading: md`**Message styles**: one sample of every kind of message inter·punct sends, to compare with the demo. Send one of these to see its samples:`,
		/** the first line of a topic's list of samples */
		samplesHeading: (topic: string) =>
			md`**Message styles: ${topic}**. Send one of these to post that sample here:`,
		/** a sample number the topic doesn't have */
		noSuchSample: (topic: string, count: number) =>
			plain`The ${topic} topic has samples 1 to ${count}.`,
		/** a topic in the list: the command that posts it, and what it has */
		listLine: (call: Text, summary: Plain | string) =>
			md`- ${call}: ${summary}`,
	},
	/** The subtext line that says which sample a message is: `-# styles embeds · 2. …`. */
	sampleLabel: (topic: string, n: number, what: Plain | string) =>
		md`-# styles ${topic} · ${String(n)}. ${what}`,
	/** the private answers to the samples' buttons and selects (route.ts) */
	route: {
		/** `name`: what the button's custom_id says it is */
		pressed: (name: string) =>
			md`You pressed ${name}. Only you can see this answer.`,
		chose: (choices: Text, select: Plain | string) =>
			md`You chose ${choices} in the ${select} select menu.`,
		/** what was chosen, one after another */
		choiceList: (choices: readonly Text[]): Text =>
			choices.reduce((all, c) => md`${all}, ${c}`),
		/** nothing was chosen */
		nothing: md`nothing`,
		/** the select menus' kinds, as the answer names them */
		selectKinds: {
			string: "string",
			user: "user",
			role: "role",
			channel: "channel",
			mentionable: "mentionable",
		},
	},
	/** the error samples (errors.ts) */
	errors: {
		failure: (list: Text) =>
			md`There's no rule 7. To see the rules and their numbers, use ${list}.`,
		/** what the permission error says the member can't do */
		permissionAction: "change the bot's settings",
		noPermissionError:
			"Everyone in this server has Manage Server, so there is no permission error to show.",
	},
	/** the errors topic's message (errors-panel.ts) */
	errorsPanel: {
		summary:
			"a failure, a permission error and an internal error, as text command replies and as answers to a press",
		label: "errors and status messages: press a button, or send a command below",
		/** the message: the label, then the commands to send, as typed */
		intro: (
			label: Text,
			typed: {
				failure: Text;
				permission: Text;
				internal: Text;
				oops: Text;
			},
		) => md`${label}
**Errors as the bot sends them today**
The buttons answer as a press does, privately. To see each error as a text command's reply, send:
- ${typed.failure}: an error a command reports
- ${typed.permission}: a permission error
- ${typed.internal}: an internal error with its code (a sample: nothing is reported)
- ${typed.oops}: a usage error, because oops isn't one of these`,
		error: "Error",
		permission: "Permission error",
		internal: "Internal error",
	},
	/** the games topic (games.ts) */
	games: {
		summary:
			"tic tac toe, rock paper scissors, connect 4 and the calculator as they look today",
		ticTacToe: "tic tac toe as it looks today",
		rockPaperScissors: "rock paper scissors as it looks today",
		connectFour:
			"connect 4 as it looks today (the board shows once someone joins)",
		calculator: "the calculator as it looks today",
	},
	/** the markdown topic (text.ts) */
	markdown: {
		summary:
			"headings, subtext, bold and the rest, code blocks, quotes, lists, links, spoilers, a long message",
		/** each sample: its label and its markdown */
		samples: [
			{
				what: "headings and subtext",
				body: md`# Heading 1
## Heading 2
### Heading 3
Normal text under the headings.
-# Subtext: the small print under a message.`,
			},
			{
				what: "bold, italic, underline, strikethrough, inline code, spoilers and links",
				body: md`**bold** · *italic* · __underline__ · ~~strikethrough~~ · ***bold italic*** · __*underline italic*__ · **__~~all of them~~__**
\`inline code\` · ||a spoiler: click it|| · **||a bold spoiler||**
[a masked link](https://interpunct.info) · [a masked link without a preview](<https://interpunct.info/help>) · <https://interpunct.info/help/fun> · https://interpunct.info`,
			},
			{
				what: "code blocks: with a language, without one, and a diff",
				body: md`\`\`\`ts
// a code block with a language
function greet(name: string): string {
	return \`Hello, \${name}!\`;
}
\`\`\`
\`\`\`
a code block without a language
\`\`\`
\`\`\`diff
- a removed line
+ an added line
\`\`\``,
			},
			{
				what: "block quotes: > for one line, >>> for the rest of the message",
				body: md`> A one-line quote.
> A second quoted line, with **bold** and \`code\`.
Text after the quote.
>>> A quote with >>>:
everything after it is quoted,

empty lines too, to the end of the message.`,
			},
			{
				what: "lists: bulleted, numbered and nested",
				body: md`- A bullet
- A bullet with **bold** and \`code\`
  - A nested bullet
    - Nested twice
- A bullet with a long line that wraps onto a second line on a phone, so you can see how far the wrapped line is indented

1. First
2. Second
   1. A nested number
   2. Another one
3. Third

* A bullet with a star`,
			},
		],
		longMessage: (max: number) =>
			plain`a long message, near ${max} characters`,
		/** filler that fits in `room` characters */
		longText,
	},
	/** the mentions topic (text.ts) */
	mentions: {
		summary:
			"member, role, channel and @everyone mentions (nobody is pinged), slash command mentions, timestamps, custom and unicode emoji, emoji-only messages",
		mentionsLabel: "mentions; none of them pings anyone",
		noRole: md`(this server has no role to mention)`,
		/** `bot`: the bot's own mention, left out while it doesn't know its id yet */
		mentions: (
			label: Text,
			m: { me: Text; bot?: Text; role: Text; channel: Text },
		) => md`${label}
Members: ${m.me}${m.bot ? md` · ${m.bot}` : ""}
Role: ${m.role}
Channel: ${m.channel}
Everyone: @everyone · @here
In a sentence: ${m.bot ? md`${m.me} asked ${m.bot} to post in ${m.channel}.` : md`${m.me} posted in ${m.channel}.`}`,
		slashLabel:
			"slash command mentions: click one to put the command in the message box",
		slash: (
			label: Text,
			c: { help: Text; autodelete: Text; play: Text; styles: Text },
		) => md`${label}
${c.help} · ${c.autodelete} · ${c.play}
A command without a known id shows as code: ${c.styles}`,
		timestampsLabel: "timestamps: each reader sees their own time zone",
		/** the timestamp formats, by their letter */
		formats: {
			t: "short time",
			T: "long time",
			d: "short date",
			D: "long date",
			f: "short date and time (the default)",
			F: "long date and time",
			R: "relative",
		},
		/** a format's letter and name, then `stamp`: a timestamp in it */
		timestamp: (format: string, name: Plain | string, stamp: Text) =>
			md`\`<t:…:${format}>\` ${name}: ${stamp}`,
		noFormat: (stamp: Text) => md`\`<t:…>\` no format: ${stamp}`,
		relative: (hourAgo: Text, inThreeDays: Text) =>
			md`An hour ago: ${hourAgo} · in three days: ${inThreeDays}`,
		customLabel: "custom emoji: the bot's markers and game emojis",
		custom: (
			label: Text,
			e: {
				success: Text;
				warning: Text;
				error: Text;
				loading: Text;
				rules: Text;
				paperSoccer: Text;
			},
		) => md`${label}
Markers: ${e.success} success · ${e.warning} warning · ${e.error} error
Animated: ${e.loading} loading · Rules button: ${e.rules}
Paper soccer: ${e.paperSoccer}
In a sentence: ${e.success} The prefix is now \`!\`.`,
		unicodeLabel: "unicode emoji in text",
		unicode: (label: Text) => md`${label}
Games: 🪨 📄 ✂️ 🎲 · Tickets: 🗑️ 📝 · Fallback markers: ✅ ⚠ ❌
Skin tone 👋🏽 · flag 🇳🇿 · joined 👩‍💻 · keycap 1️⃣`,
		/** emoji-only messages, which have no label: the list says what they are */
		unicodeOnlyLabel:
			"a message of unicode emoji alone: Discord shows them large",
		customOnlyLabel:
			"a message of custom emoji alone: Discord shows them large",
	},
	/** the embeds topic (embeds.ts) */
	embeds: {
		summary:
			"an embed with every field, a description-only embed, an embed without a color, two embeds in one message",
		everyFieldLabel:
			"every field: author with an icon, title with a link, description, color, fields, thumbnail, image, footer with an icon, timestamp",
		author: "inter·punct",
		title: "The title, which links to interpunct.info",
		description: (user: Text) =>
			md`The description has **bold**, *italic*, \`code\`, a [masked link](https://interpunct.info/help) and a mention: ${user}.

A second paragraph after an empty line.`,
		inlineField: "Inline field",
		first: "First",
		second: "Second",
		third: "Third",
		ownLineField: "A field on its own line",
		ownLineValue:
			"A field that isn't inline takes the whole width, so its text can be longer than the inline fields' text.",
		anotherInlineField: "Another inline field",
		withMarkdown: md`With **markdown** in it`,
		footer: "The footer, with an icon",
		descriptionOnlyLabel: "a description-only embed",
		descriptionOnly:
			"Only a description: compare it with the same text as a message and in a layout.",
		noColorLabel: "an embed without a color",
		noColor: "No color",
		noColorDescription: "Without a color, the bar on the left is gray.",
		twoLabel: "two embeds in one message",
		firstEmbed: "The first embed.",
		secondEmbed: "The second embed.",
	},
	/** the replies topic (replies.ts) */
	replies: {
		summary:
			"Discord replies with and without a ping, an edited message, a silent message, links with and without previews, a poll, the success and warning markers",
		noPingLabel: "a reply to your message that doesn't ping you",
		pingLabel: "a reply to your message that pings you",
		editedLabel: "an edited message",
		firstVersion: (label: Text) => md`${label}\nThis is the first version.`,
		secondVersion: (label: Text) =>
			md`${label}\nThis is the second version: Discord shows that it was edited.`,
		silent: (label: Text) =>
			md`${label}\nIt notifies nobody, and Discord marks it with a bell.`,
		silentLabel: "a silent message",
		previewsLabel: "links with previews",
		noPreviewsLabel: "the same links with their previews suppressed",
		links: (label: Text) =>
			md`${label}\nhttps://interpunct.info · https://discord.com/developers/docs/components/reference`,
		pollLabel: "a poll",
		pollQuestion: "Which sample should the demo match first?",
		pollMarkdown: "Markdown",
		pollEmbeds: "Embeds",
		pollLayouts: "Components v2 layouts",
		/** the command's own answers, which are the samples */
		warningLabel: "a text command's answer with the warning marker",
		successLabel: "a text command's answer with the success marker",
		warning: md`Saved the welcome message, but inter·punct can't send messages in #welcome. Give inter·punct's role Send Messages there.`,
		success: md`The prefix is now \`!\`. Try it: \`!help\``,
	},
	/** the buttons topic (components.ts) */
	buttons: {
		summary:
			"every button style, emoji buttons, disabled buttons, a long label, a full row of 5, every select menu with defaults, limits and disabled",
		buttonsLabel:
			"buttons: the five styles; emoji-only, emoji with a label, disabled; a long label; a full row of 5",
		primary: "Primary",
		secondary: "Secondary",
		success: "Success",
		danger: "Danger",
		link: "Link",
		roll: "Roll",
		rules: "Rules",
		disabled: "Disabled",
		disabledLink: "Disabled link",
		/** Discord's longest button label: 80 characters */
		longLabel:
			"A long label that goes on and on, to show where Discord cuts a button's text off",
		selectsLabel:
			"select menus: string (with descriptions, emoji and a default), member, role, channel, mentionable; the last four show their defaults",
		chooseFruit: "Choose a fruit",
		apple: "Apple",
		appleDescription: "Red or green",
		banana: "Banana",
		bananaDescription: "Chosen when the menu is shown",
		cherry: "Cherry",
		chooseMembers: "Choose members",
		chooseRoles: "Choose roles",
		chooseChannel: "Choose a text channel",
		chooseMentionables: "Choose members or roles",
		limitsLabel:
			"select menus: choose 0 to 3, with no placeholder text; and two disabled ones",
		colors: {
			red: "Red",
			green: "Green",
			blue: "Blue",
			yellow: "Yellow",
		},
		disabledSelect: "A disabled select menu",
		nothing: "Nothing",
		disabledMemberSelect: "A disabled member select menu",
	},
	/** the layouts topic (layouts.ts) */
	layouts: {
		summary:
			"components v2: containers with and without an accent color, text, separators, sections with a thumbnail or a button, galleries of 1 to 10, a file, rows, spoilers, a confirmation, collapsibles and overflow menus",
		/** alt text of a default avatar, 1 to 6 */
		avatar: (n: number) => plain`Discord's default avatar number ${n}`,
		successMarker: "The success marker, a green check",
		warningMarker: "The warning marker",
		errorMarker: "The error marker, a red cross",
		loadingEmoji: "The animated loading emoji",
		/** the text in the sample files */
		fileText:
			"A file component shows an uploaded file inside a components v2 message.\n",
		fileDescription: "A sample text file",
		heading: md`**A heading in bold** · 12 items`,
		body: (user: Text) =>
			md`A body paragraph in a text display. It can have **bold**, \`code\`, [a link](https://interpunct.info) and a mention: ${user}.
- a list
- of two items`,
		subtext: md`-# Subtext: a hint under the body.`,
		smallDivider: "Above: a small separator with a divider (the default).",
		largeDivider: "Above: a large separator with a divider.",
		smallNoDivider: "Above: a small separator without a divider.",
		largeNoDivider: "Above: a large separator without a divider.",
		thumbnailSection: md`**A section with a thumbnail**`,
		thumbnailBeside: md`The thumbnail sits beside up to three texts.`,
		defaultAvatar: "Discord's default avatar",
		buttonSection: md`**A section with a button**: an item and its action`,
		remove: "Remove",
		threeTexts: md`**A section with three texts**`,
		secondText: md`The second text.`,
		thirdText: md`-# The third text, as subtext.`,
		edit: "Edit",
		accentLabel:
			"a container with an accent color: text, the four separators, sections, a row inside; then a row and text outside it",
		rowBelow: md`-# Below: a row of buttons inside the container.`,
		save: "Save",
		preview: "Preview",
		cancel: "Cancel",
		outside: "Outside",
		help: "Help",
		textOutside: "A text display outside the container, after a row.",
		galleryLabel:
			"media galleries of 1, 2, 3, 4 and 5 items in a container without an accent color, then 10 outside it",
		galleryOf: (n: number) => plain`A gallery of ${n}:`,
		galleryOfTen: "A gallery of 10, outside a container:",
		fileLabel:
			"a file, spoilers (an image, a thumbnail, a file, a whole container) and a select menu in a container",
		fileComponent: "A file component:",
		spoileredImage: "A spoilered image beside one that isn't:",
		spoileredThumbnail: "A section with a spoilered thumbnail",
		selectInContainer: "A select menu in a container",
		one: "One",
		two: "Two",
		spoileredContainer: "A spoilered container: click to show it.",
		noContainerLabel:
			"no container: text displays and a row at the top level",
		noContainer: md`**A layout without a container**`,
		topLevel: "Text displays at the top level have no background.",
		next: "Next",
		confirmationLabel:
			"a destructive confirmation: the red accent (nothing is deleted)",
		deleteQuestion: md`**Delete the last 25 messages in this channel?**`,
		noUndo: "Pinned messages are kept. You can't undo this.",
		delete: "Delete 25 messages",
		foldsLabel:
			"collapsibles (one open to start with) and overflow menus: beside a text, in a row, with a group label, a danger item and a link",
		menuSection: md`**A section with an overflow menu**: an item and its other actions`,
		rename: "Rename",
		renameDescription: "A menu item's description",
		duplicate: "Duplicate",
		dangerZone: "Can't be undone",
		website: "The website",
		menuRow: md`-# Below: a button and an overflow menu in one row.`,
		foldOpen: "A part that starts open",
		foldOpenDescription: "A part's description, under its label",
		foldOpenBody: md`Each member opens and closes a part on their own screen, without telling inter·punct.`,
		foldClosed: "A closed part with a row",
		foldClosedBody:
			"A text display and a button inside a collapsible's part.",
		foldInContainer: "A collapsible inside a container",
		foldInContainerBody: md`-# Subtext in a part of a collapsible inside a container.`,
	},
	/** the interactions topic (interactions.ts) */
	interactions: {
		summary:
			"a message whose buttons answer privately, think for 3 seconds, update the message, follow up and open forms with every input",
		label: "press the buttons: each answers as a button can",
		panel: (
			label: Text,
			n: { updates: number; followUps: number; forms: number },
		) => md`${label}
**What a button press can answer**
Updated in place ${String(n.updates)} ${plural(n.updates, { one: "time", other: "times" })} · follow-ups: ${String(n.followUps)} · forms sent: ${String(n.forms)}
-# Its message commands: right-click this message (or tap and hold it), then Apps.`,
		replyPrivately: "Reply privately",
		think: "Think, then reply",
		thinkPrivately: "Think privately",
		update: "Update this message",
		updateSlowly: "Update slowly",
		followUp: "Follow up",
		formText: "Form: text",
		formPickers: "Form: pickers",
		formChoices: "Form: choices",
		privateReply: (help: Text) =>
			md`A private reply. Discord shows it only to you, with a link to dismiss it. The next step would be a command: ${help}.`,
		thought: (seconds: number) =>
			plain`This answer came after ${seconds} seconds of thinking.`,
		thoughtPrivately: (seconds: number) =>
			plain`This private answer came after ${seconds} seconds of thinking.`,
		followUpReply:
			"A follow-up: a new message after the update of the message above.",
		/** the answer to a form: what was sent */
		sent: md`You sent this form. Only you can see this answer:`,
		/** a field of the form and its value */
		field: (key: string, value: Plain | string) => md`- ${key}: ${value}`,
		/** a field's values, one after another */
		values: (values: readonly string[]) => plain`${values.join(", ")}`,
		empty: "(empty)",
		none: "(none)",
		checked: "checked",
		notChecked: "not checked",
		/** a color picker's color, as #RRGGBB */
		color: (rgb: number) =>
			plain`#${rgb.toString(16).padStart(6, "0").toUpperCase()}`,
		/** the "text" form */
		text: {
			title: "Text inputs and a select menu",
			display: md`A **text display** in a modal: it can have markdown.
-# And subtext.`,
			short: "Short text",
			shortDescription: "A label's description, under the label",
			placeholder: "A placeholder",
			paragraph: "Paragraph",
			paragraphValue: "A value filled in when the form opens.",
			stringSelect: "String select",
			chooseFruit: "Choose a fruit",
			apple: "Apple",
			banana: "Banana",
			checkbox: "Checkbox",
			checkboxDescription: "One box: on or off",
		},
		/** the "pickers" form */
		pickers: {
			title: "Member, role, channel and file pickers",
			member: "Member select",
			role: "Role select",
			channel: "Channel select",
			mentionable: "Mentionable select",
			files: "File upload",
			filesDescription: "Up to 2 images",
		},
		/** the "choices" form */
		choices: {
			title: "Radio group, checkboxes, color picker",
			intro: "Choices: one of a radio group, any of a checkbox group.",
			radio: "Radio group",
			small: "Small",
			medium: "Medium",
			mediumDescription: "An option's description",
			large: "Large",
			checkboxGroup: "Checkbox group",
			toppings: {
				cheese: "Cheese",
				tomato: "Tomato",
				olives: "Olives",
				basil: "Basil",
			},
			checkbox: "Checkbox",
			color: "Color picker",
			colorDescription: "It isn't required, so it can be left empty",
		},
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		styles: typeof en;
	}
}
