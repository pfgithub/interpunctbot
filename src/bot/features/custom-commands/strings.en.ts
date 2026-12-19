// The custom commands feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, md, plain, pluralsOf } from "../../framework/i18n";
import { joinText, type Text } from "../../framework/markup";

const plural = pluralsOf("en");

/** "a, b, c": names in a line */
const commaList = (items: readonly Text[]): Text =>
	items.reduce((list, item) => md`${list}, ${item}`);

export const en = defineCatalog({
	/** the help pages that aren't a command's (docs text) */
	pages: {
		customCommands: {
			title: "Saved replies",
			summary:
				"Add your own commands that reply with a text or a random quote.",
			short: `## Saved replies

Saved replies are your own commands, like \`rules\` or \`faq\`, that reply with a text you write. Quote lists are saved replies that reply with a random quote from a list on pastebin.com.

### Set it up
1. Open {Command|savedreplies} and press **Add a reply**: give it a name, like rules, and its text, several lines if you like. Or save a good answer you already wrote: right-click it, then Apps → interpunct → Save as a saved reply.
2. Anyone can now use it: your server's prefix, then \`rules\`, or {Command|reply rules}. {Command|reply} on its own lists them.
3. To answer someone with it, reply to their message with it (Discord's Reply, then \`rules\`), or right-click their message, then Apps → interpunct → Answer with a saved reply. Either way the answer is a reply to their message, so they're notified.
4. To change or delete one, press **Edit** on it in {Command|savedreplies}.

### What members see
{Interpunct} posts the text as you wrote it, as a reply to the message that typed the command. It doesn't ping anyone.

### Commands
{CmdSummary|savedreplies}
{CmdSummary|reply}
{CmdSummary|lists list}
{LinkSummary|/help/customcommands/quotes}

### Common problems
- "… is one of inter·punct's own commands" → Pick a name that isn't one of {Interpunct}'s commands.
- "… takes nothing after its name" → Use the saved reply on its own. To answer someone, reply to their message with it.
- Mentions in the text are shown but don't ping anyone.
`,
		},
		quotes: {
			title: "Quote lists",
			summary:
				"Make a command that replies with a random quote from a pastebin list.",
			short: `## Quote lists

A quote list is a saved reply that replies with a random quote from a paste on pastebin.com, for example a list of motivational quotes.

### Set it up
1. Create a paste on pastebin.com with one quote per paragraph (a blank line between quotes). To credit a quote, end it with " - " and the author: \`Mathematics is written for mathematicians. - Nicolaus Copernicus\`. Example: [pastebin.com/NFuKYjUN](https://pastebin.com/NFuKYjUN)
2. Open {Command|savedreplies}, press **Add a quote list**, and give it a name, like motivation, and the paste's link.
3. Use it: your server's prefix, then \`motivation\`, or {Command|reply motivation}.

To point a list at another paste, rename it or delete it, press **Edit** on it in {Command|savedreplies} (an empty link deletes it).

### Using a quote list
- \`motivation\` — a random quote
- \`motivation 3\` — quote number 3
- \`motivation halmos\` — a random quote containing every word you give
- \`motivation single\` — treat each line as its own quote, not each paragraph
- \`motivation quickread\` — the quote is deleted after a second
{Interpunct} shows the quote, its author and its number (like 2/3). Edits to the paste show up the next time the command is used.

### Commands
{CmdSummary|savedreplies}
{CmdSummary|reply}
{CmdSummary|lists list}
`,
		},
	},
	/** what the old commands answer: "`what` in one place now: /savedreplies`after`" */
	removed: {
		// prettier-ignore
		repliesWhat: md`Saved replies are added and changed`,
		// prettier-ignore
		repliesAfter: md`, then **Add a reply**, or **Edit** on a reply (an empty text deletes it).`,
		// prettier-ignore
		listsWhat: md`Quote lists are added and changed`,
		// prettier-ignore
		listsAfter: md`, then **Add a quote list**, or **Edit** on a list (an empty link deletes it).`,
		// prettier-ignore
		removedWhat: md`Custom commands are deleted`,
		// prettier-ignore
		removedAfter: md`: press **Edit** on one, and empty its text, link or name.`,
		/** `ip!command` and /command; `now` is /savedreplies */
		renamed: (now: Text) =>
			md`Saved replies and quote lists are added and changed in ${now}.`,
	},
	/** `lists list` */
	list: {
		description: "Show the server's saved replies and quote lists.",
		extendedDescription:
			"Anyone can use it. They're added and changed in {Command|savedreplies}.",
		examples: ["lists list"],
		/** every custom command, a line each; `panel` is /savedreplies */
		all: (lines: readonly Text[], panel: Text) =>
			lines.length
				? md`**This server's saved replies**\n${joinText(lines, "\n")}\n-# They're added and changed in ${panel}.`
				: md`**This server's saved replies**\n-# None yet.\n-# They're added and changed in ${panel}.`,
		/** a line: how it's typed, and what it posts */
		line: (typed: Text, posts: Text) => md`- ${typed}: ${posts}`,
		postsQuote: (pasteId: string) =>
			md`a random quote from <https://pastebin.com/${pasteId}>`,
		postsPanel: (panel: Text) => md`the role buttons saved as ${panel}`,
	},
	/** a quote list's answers; `list` is its name */
	quotes: {
		noPaste: (list: Text) =>
			md`There's no list named ${list}.\n> More Info: <https://interpunct.info/lists>`,
		pasteGone: (list: Text, pasteId: string) =>
			md`Couldn't get the list ${list} from pastebin: <https://pastebin.com/${pasteId}> was deleted or isn't public.\n> More Info: <https://interpunct.info/lists>`,
		pastebinDown: (list: Text) =>
			md`Couldn't get the list ${list}: pastebin didn't answer. Try again in a bit.`,
		/** shown as the quote when none has the words */
		noResults: (search: string) => plain`No results for ${search}.`,
	},
	/** /reply */
	reply: {
		description:
			"Post one of the server's saved replies or quote lists in the channel, or see the list of them.",
		extendedDescription:
			"Without a name, it shows you the server's saved replies and quote lists; only you see the list. With a name, it posts that reply in the channel, as typing it after the prefix does. The name is suggested as you type it. For a quote list, **words** picks the quote: a number, words it has, `single` or `quickread`, as after the list's name in text.",
		examples: ["reply", "reply rules"],
		nameArg: "The saved reply or quote list. Leave it out for the list.",
		wordsArg: "For a quote list: a quote's number, or words it has.",
		noSuch: (name: Text, list: Text) =>
			md`There's no saved reply or quote list named ${name}. ${list} lists them.`,
		/** a panel command: it posts role buttons, and is only typed */
		typedOnly: (typed: Text) =>
			md`That one posts role buttons: type ${typed} to post them.`,
	},
	/** a saved reply typed */
	run: {
		takesNothing: (typed: Text) =>
			md`${typed} takes nothing after its name. To answer someone with it, reply to their message with ${typed}.`,
		noText: (command: Text) =>
			md`This saved reply has no text. Give it one with **Edit** in ${command}.`,
	},
	/** why what a form was submitted with isn't a command (save-reply.ts) */
	whyNot: {
		/** what was typed is kept as a draft; `editWith` is /savedreplies */
		kept: (why: Text, editWith: Text) =>
			md`${why}\n-# Kept as you typed it in ${editWith}: it doesn't run until that's fixed with its **Edit**.`,
		exists: (name: Text, editWith: Text) =>
			md`There's already a command named ${name}: choose another name, or edit that one with ${editWith}.`,
		reserved: (name: Text) =>
			md`${name} can't be a command's name. Choose another.`,
		builtIn: (name: Text) =>
			md`${name} is one of inter·punct's own commands. Choose another name.`,
		// prettier-ignore
		noName: md`Give it a name: members type it after the prefix.`,
		// prettier-ignore
		missing: md`That one was removed meanwhile.`,
		// prettier-ignore
		notAPasteLink: md`Give the paste's link on pastebin.com, like https://pastebin.com/NFuKYjUN.`,
		tooLong: (max: number) =>
			md`A reply's text can have at most ${max} characters. For a longer one, make it a design on the website.`,
	},
	/** /savedreplies */
	panel: {
		description:
			"The server's saved replies and quote lists: add one, or edit or delete one.",
		/** a sample name: a placeholder, and the example when there's no reply yet */
		sampleName: "rules",
		about: (example: Text) =>
			md`Anyone can type one after the prefix, like ${example}. To answer someone, reply to their message with it, or open the menu on their message: Apps → interpunct → Answer with a saved reply.`,
		/** under the cards: the others, by name */
		andOthers: (names: readonly Text[], more: number) =>
			more > 0
				? md`-# And ${commaList(names)}, ${more} more.`
				: md`-# And ${commaList(names)}.`,
		/** a saved reply's card: its name, ✨ for a design, the start of its text */
		reply: (name: Text, fancy: boolean, preview: Text) =>
			fancy
				? md`**${name}** ✨\n${preview}`
				: md`**${name}**\n${preview}`,
		quoteList: (name: Text, pasteId: string | undefined) =>
			pasteId
				? md`**${name}** 📜 a quote list\n-# A random quote from <https://pastebin.com/${pasteId}>`
				: md`**${name}** 📜 a quote list\n-# A random quote from pastebin.com`,
		savedPanel: (name: Text, panelName: Text | undefined) =>
			panelName
				? md`**${name}** 🔘 a saved panel\n-# Posts the role buttons saved as ${panelName}.`
				: md`**${name}** 🔘 a saved panel\n-# Posts the role buttons.`,
		/** a draft's card: a form's answer kept as typed, what's wrong with it, the start of its text */
		draft: (
			name: Text,
			problem: Text | undefined,
			preview: Text | undefined,
		) => {
			const why = problem
				? md`-# ⚠️ ${problem}`
				: // prettier-ignore
					md`-# Nothing is wrong with it any more: submit its **Edit** form to use it.`;
			return preview
				? md`**${name}** doesn't run yet\n${why}\n${preview}`
				: md`**${name}** doesn't run yet\n${why}`;
		},
		edit: "Edit",
		// prettier-ignore
		none: md`-# None yet. Add one here, or save a good answer from its message: Apps → interpunct → Save as a saved reply.`,
		addReply: "Add a reply",
		addList: "Add a quote list",
		/** the reply form */
		editReply: "Edit the reply",
		replyLabel: "Reply",
		replyAboutEditing:
			"Text, or a design code from the website. Empty: the reply is deleted.",
		replyAbout:
			"Text, or a design code from the website. Mentions in it don't ping.",
		name: "Name",
		nameAbout: "Typed after the prefix. Not case sensitive.",
		nameAboutDeletes:
			"Typed after the prefix. Empty: the command is deleted.",
		/** the quote list form */
		editList: "Edit the quote list",
		link: "Pastebin link",
		linkAboutEditing:
			"The paste with the quotes. Empty: the list is deleted.",
		linkAbout:
			"The paste with the quotes, like https://pastebin.com/NFuKYjUN",
		linkSample: "https://pastebin.com/NFuKYjUN",
		/** how a paste becomes quotes, and how members use the list */
		// prettier-ignore
		howTo: md`-# Put a blank line between quotes; end one with " - " and a name to credit it. inter·punct downloads the paste each time, so edits to it show at once. Members add a number for that quote, words for a quote with them, \`single\` for one line, \`quickread\` for a reply that goes after a second.`,
		/** the panel command form */
		editPanel: "Edit the panel's command",
		panelAbout: (panelName: Text | undefined) =>
			panelName
				? md`-# It posts the role buttons saved as ${panelName}. To make a new message of role buttons, use /rolebuttons.`
				: // prettier-ignore
					md`-# It posts the role buttons saved. To make a new message of role buttons, use /rolebuttons.`,
		/** /settings */
		areaName: "Saved replies",
		/** the /settings summary: "2 replies, 1 quote list" */
		summary: (replies: number, lists: number) => {
			const parts = [
				...(replies
					? [
							plural(replies, {
								one: plain`${replies} reply`,
								other: plain`${replies} replies`,
							}),
						]
					: []),
				...(lists
					? [
							plural(lists, {
								one: plain`${lists} quote list`,
								other: plain`${lists} quote lists`,
							}),
						]
					: []),
			];
			return parts.length
				? parts.reduce((all, part) => plain`${all}, ${part}`)
				: plain`None yet.`;
		},
	},
	/** the message menu (message-menu.ts) */
	menu: {
		save: "Save as a saved reply",
		/** what Manage Server is needed to do */
		saveReplies: "save replies",
		noText: "That message has no text to save.",
		name: "Name",
		nameAbout: "Members type it after the prefix, like ip!rules.",
		reply: "Reply",
		designAbout: "The message's design code. Mentions in it don't ping.",
		textAbout: "The message's text. Mentions in it don't ping.",
		saved: (typed: Text, editWith: Text) =>
			md`Saved ${typed}. Anyone can type it; to answer someone with it, open the menu on their message: Apps → interpunct → **Answer with a saved reply**. Change it with ${editWith}.`,
		answer: "Answer with a saved reply",
		noReplies: (command: Text) =>
			md`This server has no saved replies. Add them with ${command}.`,
		/** the question at the top of the form; `quoted` is its first line */
		asked: (author: Text, quoted: Text | undefined) =>
			quoted
				? md`${author} asked:\n> ${quoted}`
				: md`${author} asked:\n> *(no text)*`,
		postedAsReply: "Posted as a reply to their message.",
		chooseReply: "Choose a reply",
		byName: (count: number) =>
			plain`Its name, as typed after the prefix. This server has ${count} saved replies; /reply lists them.`,
		/** under the answer */
		answeredBy: (member: Text, typed: Text) =>
			md`-# Answered by ${member} with ${typed}`,
		// prettier-ignore
		noSuchReply: md`There's no saved reply by that name.`,
		// prettier-ignore
		removed: md`That reply was removed meanwhile.`,
		// prettier-ignore
		needSend: md`You need **Send Messages** in that channel to answer there.`,
		cantReply:
			"Couldn't reply there: inter·punct can't send messages in that channel.",
		// prettier-ignore
		answered: md`Answered.`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		customCommands: typeof en;
	}
}
