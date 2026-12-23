// The quickrank feature's text in English (plans/framework.md, "Text and locales").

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

const mainPage = `## Quickrank

Quickrank lets your moderators give members one or more roles quickly:
- by reacting to the member's message with a rank emoji, then ✅: the quickest way
- from the member's message: right-click it (or long-press it), then Apps → Give rank, then the rank. Right-click the member instead to give them a rank without a message.
- by name, with {Command|rank}

A rank can also give other roles with it, so ranking someone SUB-10 can give SUB-15 and SUB-20 as well.

### What it looks like
Apps → **Give rank** on a member's message shows a button for each rank you may give: one tap gives it. With timed ranks, **Type their time** there opens a box for the member's time.

Every way of giving a rank says the same in the channel: "@member got @SUB-10 for this, from @verifier." It's a reply to the member's message when the rank is for one (Give rank on a message, and reactions), so the channel sees which message got which rank. It pings the member only. From Give rank, {Command|rank} and a ticket's rank menu you also get a private Undo, which takes the roles back and says so on the announcement. After a reaction, take your ✅ off within 15 minutes to do the same.

In a ticket, the first message has a rank menu: the ranks you pick go to the member who opened the ticket.

### Who can rank
- Members with Manage Roles: the roles below their highest role.
- Members with one of the roles chosen under "Who can give ranks" in {Command|quickrank}: every rank.

{Interpunct} needs Manage Roles, and its highest role must be above the roles it gives.

### Set it up
{Command|quickrank} opens the server's ranks. **Add a rank** asks for its role, the names typed after {Command|rank}, an emoji, a time and the ranks it also gives; **Edit** on a rank changes or deletes it. See {LinkDocs|/help/quickrank/setup}.

### Commands
{CmdSummary|quickrank}
{CmdSummary|rank}

### Common problems
- Reacting does nothing: rank emojis must be this server's own custom emojis or emojis like 🏆, and you need Manage Roles or a role that may give ranks.
- "inter·punct can't give that role: the role must be below inter·punct's highest role." → Move {Interpunct}'s role above the rank roles in Server Settings → Roles.
- "@role is above inter·punct's highest role" (after a reaction) → Move {Interpunct}'s role above that role in Server Settings → Roles.
- "@role is above your highest role" or "You need the Manage Roles permission" (after a reaction) → You need Manage Roles with your highest role above that role, or a role that may give ranks.
- "Couldn't find that member on this server." → They aren't on the server anymore.
- More errors: {LinkDocs|/errors/quickrank}`;

const setupPage = `## Quickrank setup

This example sets up three speedrun ranks, {Mention|@SUB-10}, {Mention|@SUB-15} and {Mention|@SUB-20}, where SUB-10 also gives the other two. You need Manage Server to set them up, and Manage Roles with your highest role above each rank role.

### 1. Check inter·punct's role
In Server Settings → Roles, give {Interpunct} Manage Roles and drag its role above the rank roles.

### 2. Add the ranks
Open {Command|quickrank} and press **Add a rank** for each one: pick the role, give it names (like sub-10), and, if you like, an emoji (one of this server's, or one like 🏆: **Type an emoji…** takes any) and a time (under 10 minutes for SUB-10). Under "Also gives", pick the ranks that come with it: SUB-15 and SUB-20 for SUB-10. The page reads the rank back as a sentence before you save it.

### 3. Let roles rank without Manage Roles (optional)
Under "Who can give ranks" on the panel, pick roles like {Mention|@Verifiers}. Members with one of them can give every rank, so don't make admin roles ranks.

### 4. Try it
React to a member's message with a rank's emoji, then ✅. Or right-click it, then Apps → Give rank, then the rank. To change or delete a rank, press **Edit** on it in {Command|quickrank}; after **Delete this rank**, **Undo** puts it back.`;

export const en = defineCatalog({
	/** the guide and error pages (docs text) */
	docs: {
		main: {
			title: "Quickrank",
			summary:
				"Let moderators give ranks from a member's message, by name or by a reaction.",
			short: mainPage,
		},
		setup: {
			title: "Quickrank setup",
			summary:
				"Set up rank names, emojis, times and what each rank also gives.",
			short: setupPage,
		},
		errors: {
			title: "Quickrank errors",
			summary:
				"Errors from rank and the quickrank panel, and how to fix them.",
			short: `## Quickrank errors
{LinkSummary|/errors/quickrank/invalid-role}
{LinkSummary|/errors/quickrank/invalid-member}
{LinkSummary|/errors/quickrank/invalid-sub-time}
{LinkSummary|/errors/quickrank/deleted-role}`,
		},
		invalidRole: {
			overview:
				"There's no rank by that name. See the rank names in {Command|quickrank}.",
			detail: "Rank names are set in {Command|quickrank}; separate several names with commas.",
		},
		invalidMember: {
			overview: "Couldn't find that member on this server.",
			detail: "Mention the member (or use their ID) as the first argument of {Command|rank}.",
		},
		invalidSubTime: {
			overview: "Give a number of minutes after sub, like sub-10.",
			detail: "",
		},
		deletedRole: {
			overview:
				"One of the roles that rank gives was deleted. In {Command|quickrank}, press Edit on the rank and choose another role.",
			detail: "",
		},
	},
	/** what the setup commands /quickrank replaced answer (removed.ts) */
	removed: {
		// prettier-ignore
		what: md`Ranks are set up`,
		// prettier-ignore
		after: md`, then **Add a rank**, or **Edit** on a rank to change its names, emoji, time or what it also gives. Who may give ranks is on the panel too.`,
	},
	/** `rank` and /rank */
	rank: {
		description: "Give a member one or more quickrank roles by name.",
		extendedDescription:
			"Each name gives its role plus every role it provides. sub-N (or subN) gives every time rank of N minutes or more. Roles the member already has are skipped. The channel is told who got what, as with the other ways of giving a rank, and you get a private Undo (not on the text form). You need Manage Roles with your highest role above each role given, or a quickrank role. {Interpunct} needs Manage Roles and a role above them.\n\n### Common problems\n- A usage error after sub-N → no time rank matches N. The times are in {Command|quickrank}.",
		examples: [
			"rank {Mention|@member} gold pot",
			"rank {Mention|@member} sub-10",
		],
		args: {
			/** its placeholder in the usage line */
			whoLabel: "member",
			who: "The member to rank",
			ranks: "Rank names, separated by commas, like sub-10, gold pot",
		},
	},
	/** what giving a rank says, wherever it's given (grant.ts) */
	grant: {
		/** the audit log's reason for giving ranks ("Given by …") */
		given: "Given",
		/** the audit log's reason for Undo ("Taken back by …") */
		takenBack: "Taken back",
		/** in the channel: "@member got @A and @B for this, from @giver." */
		got: (member: Text, roles: Text, giver: Text, forMessage: boolean) =>
			forMessage
				? md`${member} got ${roles} for this, from ${giver}.`
				: md`${member} got ${roles}, from ${giver}.`,
		/** the announcement after Undo */
		gotTakenBack: (
			member: Text,
			roles: Text,
			taker: Text,
			forMessage: boolean,
		) =>
			forMessage
				? md`~~${member} got ${roles} for this.~~ Taken back by ${taker}.`
				: md`~~${member} got ${roles}.~~ Taken back by ${taker}.`,
		/** the member has every role already */
		has: (member: Text, roles: Text) => md`${member} has ${roles} already.`,
		/**
		 * roles of a rank Discord didn't give (the others are given and stay): one sentence
		 * per reason, `n` roles
		 */
		notGiven: {
			refused: (roles: Text, n: number) =>
				plural(n, {
					one: md`Discord didn't let inter·punct give ${roles}. Move inter·punct's role above it and check it has the **Manage Roles** permission, then give the rank again.`,
					other: md`Discord didn't let inter·punct give ${roles}. Move inter·punct's role above them and check it has the **Manage Roles** permission, then give the rank again.`,
				}),
			deleted: (roles: Text, n: number) =>
				plural(n, {
					one: md`${roles} was deleted, so it wasn't given.`,
					other: md`${roles} were deleted, so they weren't given.`,
				}),
			error: (roles: Text) =>
				md`Something went wrong giving ${roles}. Give the rank again to try once more.`,
		},
	},
	/** Give a rank: the menu on a member's message, and its panel (give.ts, give-view.ts) */
	give: {
		cantRank: md`You need the **Manage Roles** permission or a quickrank role to give ranks.`,
		cantTakeBack: md`You need the **Manage Roles** permission or a quickrank role to take ranks back.`,
		/** `call` is /quickrank */
		noRanks: (call: Text) =>
			md`There are no ranks you can give. To set them up, use ${call}.`,
		memberLeft: "The member who sent that message left the server.",
		// prettier-ignore
		botMessage: md`That's inter·punct's own message. Give a rank on the member's message.`,
		// prettier-ignore
		toBot: md`Bots can't be given ranks.`,
		notMember: (member: Text) => md`${member} isn't on the server.`,
		gone: "That rank can't be given anymore.",
		/** a role's name when the server doesn't have it */
		deletedRole: "deleted role",
		/** the member's message, quoted: its first line */
		quoted: (line: Text) => md`> ${line}`,
		// prettier-ignore
		noText: md`> *(no text)*`,
		/** a note under the ranks: "SUB-10 also gives SUB-15 and SUB-20" */
		alsoGives: (rank: string, gives: Plain | string): Plain =>
			plain`${rank} also gives ${gives}`,
		cantReadTime: (typed: Text) =>
			md`${typed} isn't a time. Try something like \`9:41\` or \`12m 5s\`.`,
		noTimedRank: (typed: Text) =>
			md`No timed rank is for a time of ${typed}.`,
		/** the panel once the roles are taken back */
		tookBack: (roles: Text, member: Text) =>
			md`Took ${roles} back from ${member}.`,
		/** the panel once the roles are given; `where` says where the channel was told */
		gave: (member: Text, roles: Text, where: Text) =>
			md`Gave ${member} ${roles}.\n-# ${where}`,
		// prettier-ignore
		postedInChannel: md`Posted it in the channel.`,
		// prettier-ignore
		postedUnderMessage: md`Posted it under their message.`,
		// prettier-ignore
		couldNotPost: md`Discord didn't let inter·punct post it in that channel.`,
		undo: "Undo",
		chooseRank: "Choose a rank",
		/** one of several selects of ranks */
		chooseRankFrom: (from: number, to: number): Plain =>
			plain`Choose a rank (${from} to ${to})`,
		hasIt: "They have it already",
		/** `call` is /rank */
		onlyFirst: (n: number, call: Text) =>
			md`Only the first ${n} ranks fit here. Give the others with ${call}.`,
		/** under the rank buttons when some are disabled */
		// prettier-ignore
		greyedOut: md`Greyed-out ranks are ones they have already.`,
		/** the panel: the member's message, then notes joined by " · " */
		pick: (member: Text, snippet: Text, notes: readonly Text[]) =>
			notes.length
				? md`Give ${member} a rank for their message:\n${snippet}\n-# ${joinWith(notes, " · ")}`
				: md`Give ${member} a rank for their message:\n${snippet}`,
		/** the panel opened on the member, with no message of theirs */
		pickMember: (member: Text, notes: readonly Text[]) =>
			notes.length
				? md`Give ${member} a rank:\n-# ${joinWith(notes, " · ")}`
				: md`Give ${member} a rank:`,
		typeTime: "Type their time",
		/** the form for the member's time */
		timeForm: {
			title: "Their time",
			label: "Time",
			description:
				"Like 9:41 or 12m 5s: gives the timed rank it's under.",
		},
	},
	/** reacting with a rank's emoji, said in the channel (reactions.ts) */
	reactions: {
		/** "@ranker, why nothing was given" */
		toRanker: (ranker: Text, text: Text) => md`${ranker}, ${text}`,
		notOnServer: (member: Text) => md`${member} isn't on the server.`,
		/** `icon` is the error emoji; `role` the role as the server shows it */
		roleDeleted: (icon: Text) =>
			md`${icon} One of the roles that rank gives was deleted.`,
		youNeedManageRoles: (icon: Text, role: Text) =>
			md`${icon} You need the **Manage Roles** permission to give ${role}.`,
		aboveYours: (icon: Text, role: Text) =>
			md`${icon} ${role} is above your highest role, so you can't give it.`,
		iNeedManageRoles: (icon: Text, role: Text) =>
			md`${icon} inter·punct needs the **Manage Roles** permission to give ${role}.`,
		aboveMine: (icon: Text, role: Text) =>
			md`${icon} ${role} is above inter·punct's highest role. Move inter·punct's role above it so it can give the role.`,
		/** some roles of the rank weren't given: `reasons` is grant.notGiven's sentences */
		notGiven: (icon: Text, reasons: Text) => md`${icon} ${reasons}`,
		/** the ranker took their ✅ off but may no longer give ranks */
		cantTakeBack: (icon: Text) =>
			md`${icon} You need the **Manage Roles** permission or a quickrank role to take ranks back.`,
	},
	/** a ticket's rank menu and the Rank button of older tickets (ticket-menu.ts, ticket-ranking.ts) */
	ticket: {
		menu: "🏅 Give the member a rank",
		/** a rank's option: the names of the roles it also gives */
		alsoGives: (names: readonly string[]): Plain =>
			plain`Also gives ${names.join(", ")}`,
		noRanks: "There are no ranks you can give.",
		which: (member: Text) => md`Which ranks should ${member} get?`,
	},
	/** the /quickrank panel (panel.ts) */
	panel: {
		/** the settings area */
		area: {
			name: "Quickrank",
		},
		/** /settings' line for it */
		summary: (n: number): Plain =>
			n
				? plural(n, { one: plain`${n} rank`, other: plain`${n} ranks` })
				: plain`No ranks yet.`,
		/** under the heading */
		// prettier-ignore
		count: (n: number) =>
			n
				? plural(n, { one: md`${n} rank`, other: md`${n} ranks` })
				: md`No ranks yet`,
		command: {
			description:
				"Set up ranks: a panel of the roles your moderators can give quickly, their names, emojis and times, and who can give them.",
			slashDescription:
				"Set up ranks: roles your moderators can give quickly, and who can give them.",
		},
		/** a rank's time on its card and in its sentence */
		under: (duration: Plain | string) => md`under ${duration}`,
		/** a rank's card: its role, then its emoji, names and time */
		card: (role: Text, ways: readonly Text[]) =>
			ways.length ? md`${role} · ${joinWith(ways, " · ")}` : role,
		cardGives: (roles: Text) => md`-# Also gives ${roles}`,
		edit: "Edit",
		// prettier-ignore
		roleDeleted: md`⚠️ One of its roles was deleted. Edit it to choose another.`,
		// prettier-ignore
		botNeedsManageRoles: md`⚠️ inter·punct needs the **Manage Roles** permission to give ranks. Give it to inter·punct's role in Server Settings → Roles.`,
		botCantGive: (role: Text) =>
			md`⚠️ inter·punct can't give ${role} because it isn't below inter·punct's highest role. Drag inter·punct's role above it in Server Settings → Roles.`,
		// prettier-ignore
		empty: md`A rank is a role your moderators give in two clicks, like a speedrun time or a verified tag. It can give other roles with it.`,
		// prettier-ignore
		whoCanRank: md`**Who can give ranks**\n-# Members with Manage Roles can give the ranks below their highest role. Members with one of these roles can give every rank.`,
		onlyManageRoles: "Only members with Manage Roles",
		/** `call` is /rank */
		howToGive: (call: Text) =>
			md`-# To give a rank, react to the member's message with its emoji, then ✅. Or right-click (or long-press) the message → **Apps** → **Give rank** → the rank. Or use ${call}.`,
		/** the jump menu past one page of ranks */
		jump: "Jump to a rank",
		/** the list's things, in the plural ("No ranks yet.") */
		ranksWord: "ranks",
		addRank: "Add a rank",
		// prettier-ignore
		addMany: md`**Add many ranks at once**\n-# Each role becomes a rank named after it, with the server emoji of the same name if there is one. Edit them after for a time or what they also give.`,
		chooseRoles: "Choose roles",
		/** the rank page's sentence */
		// prettier-ignore
		chooseRole: md`Choose the role this rank gives.`,
		givesWith: (role: Text, also: Text) => md`${role}, and with it ${also}`,
		// prettier-ignore
		fromMessage: md`from the member's message (**Apps** → **Give rank**)`,
		byReacting: (emoji: Text) => md`by reacting with ${emoji}`,
		/** `call` is /rank */
		withRank: (call: Text, names: Text) => md`with ${call} and ${names}`,
		forTime: (under: Text) => md`for a time ${under}`,
		sentence: (gives: Text, ways: Text) =>
			md`This rank gives ${gives}.\nModerators give it ${ways}.`,
		// prettier-ignore
		roleHeading: md`**Role**\n-# The role this rank gives.`,
		chooseARole: "Choose a role",
		// prettier-ignore
		alsoGivesHeading: md`**Also gives**\n-# Lower ranks that come with it: SUB-10 also gives SUB-15 and SUB-20.`,
		nothingElse: "Nothing else",
		// prettier-ignore
		emojiHeading: md`**Emoji**\n-# React with it on a member's message, then click ✅.`,
		noEmoji: "No emoji",
		noServerEmojis: "This server has no custom emojis",
		// prettier-ignore
		timeHeading: md`**Time**\n-# For timed ranks: a time under this gives the rank.`,
		noTime: "No time",
		underOption: (duration: Plain | string): Plain =>
			plain`Under ${duration}`,
		/** the Custom… time option's example */
		customExample: "7m 30s",
		cancel: "‹ Cancel",
		deleteRank: "Delete this rank",
		// prettier-ignore
		newRank: md`## New rank`,
		changeRank: (role: Text) => md`## Change ${role}`,
		/** the names, in code style, or none; `call` is /rank */
		names: (names: readonly Text[], call: Text) =>
			md`**Names** · ${names.length ? joinWith(names, ", ") : md`none`}\n-# Moderators type one after ${call} to give the rank.`,
		change: "Change",
		addTheRank: "Add the rank",
		saveChanges: "Save changes",
		namesForm: {
			title: "Rank names",
			label: "Names",
			description: "One per line. Upper and lower case don't matter.",
			placeholder: "sub-10\nsub 10",
		},
		timeForm: {
			title: "Time",
			label: "Under",
			description: "Like 7m 30s or 1h.",
		},
		// prettier-ignore
		everyone: md`@everyone can't be a rank.`,
		managed: (role: Text) =>
			md`${role} belongs to an integration (like a bot's own role or the Server Booster role), so nobody can give it.`,
		// prettier-ignore
		youNeedManageRoles: md`You need the **Manage Roles** permission to set up ranks.`,
		aboveYours: (role: Text) =>
			md`You can't give ${role} because it isn't below your highest role.`,
		ranksAlready: (n: number, roles: Text) =>
			plural(n, {
				one: md`${roles} is a rank already.`,
				other: md`${roles} are ranks already.`,
			}),
		nameTaken: (n: number, roles: Text) =>
			plural(n, {
				one: md`Another rank has the name of ${roles}, so it wasn't added. Add it with **Add a rank**.`,
				other: md`Other ranks have the names of ${roles}, so they weren't added. Add them with **Add a rank**.`,
			}),
		rankAlready: (role: Text) => md`${role} is a rank already.`,
		/** ✅ confirms a reaction ranking */
		confirmEmoji: (emoji: string) =>
			md`${emoji} can't be a rank's emoji: it's the one you click to confirm a ranking.`,
		/** under the list after Delete this rank */
		deleted: (role: Text) => md`Deleted the rank for ${role}.`,
		undo: "Undo",
		emojiTaken: (emoji: Text, role: Text) =>
			md`${emoji} gives ${role} already. Choose another emoji.`,
		/** what was typed on the rank page that keeps it from being saved: one under its part */
		problem: (problem: Text) => md`⚠️ ${problem}`,
		/** the answer to a form kept with problems (comma, reserved, nameTakenByRank, cantReadTime) */
		kept: (problems: Text) =>
			md`${problems}\n-# What you typed is kept on the page. Change it there before you save the rank.`,
		comma: (name: Text) =>
			md`${name} can't be a name because names can't have commas.`,
		reserved: (name: Text) => md`${name} can't be a name. Choose another.`,
		nameTakenByRank: (name: Text) =>
			md`${name} is another rank's name already. Choose another.`,
		cantReadTime: (typed: Text) =>
			md`${typed} isn't a time. Try something like \`7m 30s\` or \`1h\`.`,
		/** what deletedAlready calls it: "That rank was deleted already." */
		rankWord: "rank",
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		quickrank: typeof en;
	}
}
