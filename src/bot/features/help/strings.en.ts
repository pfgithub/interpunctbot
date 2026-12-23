// The help feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, md, plain, type Plain } from "../../framework/i18n";
import type { Text } from "../../framework/markup";

// Quoted in the privacy policy: where the bot and its data are hosted.
const HOSTING = "Hetzner in Helsinki, Finland (EU)";
const POLICY_UPDATED = "2026-12-10";
const CONTACT = "interpunct@pfg.pw";
const SECURITY_CONTACT = "interpunct.security@pfg.pw";
const HOME_INTRO =
	"{Interpunct} is a Discord bot that helps you run your server: tickets, autodelete rules, role buttons, welcome messages, and games your members can play together. It's made by pfg.";
const HOME_LINKS =
	"- [Support server](<https://interpunct.info/support>)\n- [Source code](<https://github.com/pfgithub/interpunctbot>)";

export const en = defineCatalog({
	/** /help's categories and the topics with a title of their own (catalog.ts) */
	categories: {
		setup: {
			name: "Set up",
			about: "Add inter·punct, give it what it needs, and choose how it works on your server.",
		},
		tickets: {
			name: "Tickets",
			about: "Private channels where a member talks to your staff.",
		},
		messages: {
			name: "Messages and roles",
			about: "Welcome messages, buttons that give roles, ranks, and replies of your own.",
		},
		moderation: {
			name: "Moderation",
			about: "Delete messages, slow a channel down, and keep unwanted members out.",
		},
		games: {
			name: "Games and fun",
			about: "Games your members play with buttons, and small commands.",
		},
		diagnose: "Diagnose",
		pinbottom: "Pinned at the bottom",
	},
	/** the website's help page: the categories and their topics (docs text) */
	home: {
		title: "Help",
		summary: "Every inter·punct command, by topic",
		/** the page: its heading and introduction, then the categories (`category`) */
		short: (categories: Plain): Plain =>
			plain`## inter·punct help\n{Interpunct} helps you run a Discord server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Just added {Interpunct}? Start with {LinkDocs|/help/start}.${categories}`,
		/** a category: its name as a heading, what it's for, and its topics (`topic`, a line each) */
		category: (name: Plain, about: Plain, topics: Plain): Plain =>
			plain`\n\n### ${name}\n${about}\n${topics}`,
		/** a topic in its category: its page's title and summary */
		topic: (path: string): Plain => plain`{LinkSummary|${path}}`,
	},
	/** the help panel (panel.ts) */
	panel: {
		/** the home page: its heading, and the help command as the reader uses it */
		home: (help: Text) =>
			md`## inter·punct help\ninter·punct helps you run a Discord server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Pick a topic, or type ${help} and a command's name.`,
		// prettier-ignore
		hidden: md`-# Topics for server staff are left out, as you can't use them here. The website lists every topic.`,
		/** a category on the home page */
		category: (icon: string, name: Plain, about: Plain) =>
			md`${icon} **${name}**\n-# ${about}`,
		/** a category's page: its heading */
		categoryHeading: (icon: string, name: Plain, about: Plain) =>
			md`## ${icon} ${name}\n-# ${about}`,
		/** a topic in its category: title, command, what it's for, where it stands */
		topic: (
			title: Text,
			command: Text | undefined,
			summary: Text,
			state: Text | undefined,
		) =>
			md`**${title}**${command ? md` · ${command}` : ""}\n-# ${summary}${state ? md`\n-# On this server: ${state}` : ""}`,
		/** a topic page's title as its heading, when the page starts with none */
		pageTitle: (title: Text) => md`## ${title}`,
		/** a topic page's heading, and where its settings stand on this server */
		heading: (head: Text, state: Text | undefined) =>
			state ? md`${head}\n-# On this server: ${state}` : head,
		onWebsite: "On the website",
		moreOnWebsite: "More on the website",
		browse: "Browse",
		details: "Details",
		jump: "Jump to a topic",
		helpHome: "Help home",
		back: "‹ Back",
		share: "Share",
		/** under a shared page: who shared it, and the help command */
		shared: (by: Text, help: Text) => md`-# Shared by ${by} with ${help}`,
		/** a topic's commands, one after another */
		nextCommand: (commands: Text, command: Text) =>
			md`${commands} · ${command}`,
		/** the jump menu's choice for a category, when the topics don't all fit */
		jumpCategory: (icon: string, name: Plain): Plain =>
			plain`${icon} ${name}`,
		/** above the home page, when help has no page for what was asked */
		notFound: (asked: Text) => md`There's no help page for ${asked}.`,
		/** the same, with the closest pages under it */
		notFoundClosest: (asked: Text) =>
			md`There's no help page for ${asked}. These are the closest.`,
	},
	/** /help's docs */
	command: {
		label: "command or topic",
		description:
			"Show help for a command or topic, or the list of topics. Give a command name, like `purge` or `slowmode`, or a topic, like `autodelete`. With nothing, it shows the topics by category. Only you see it, and Share posts the page for everyone.",
		extendedDescription:
			'### Common problems\n- "There\'s no help page for …" → Check the spelling, or pick one of the closest pages under it.',
		examples: ["help purge"],
		arg: "A command or topic, like purge or slowmode (leave empty for the list)",
		/** a suggestion while typing: the page's title and summary */
		suggestion: (title: Plain | string, summary: Plain | string): Plain =>
			plain`${title}: ${summary}`,
	},
	about: {
		description:
			"Show who runs inter·punct, the invite link and the support server.",
		examples: ["about"],
	},
	/** text commands that aren't one (unknown-command.ts) */
	unknown: {
		command: (typed: Text, help: Text) =>
			md`There's no command ${typed}. To see the commands, use ${help}.`,
		/** with the command closest to what was typed */
		commandDidYouMean: (typed: Text, meant: Text, help: Text) =>
			md`There's no command ${typed}. Did you mean ${meant}? To see the commands, use ${help}.`,
		/** what the bot's mention alone answers */
		mention: (prefix: Text, help: Text, typedHelp: Text) =>
			md`inter·punct's prefix for text commands here is ${prefix}. To see what it can do, use ${help} or ${typedHelp}.`,
	},
	/** the welcome a new server gets, and invite (onboarding.ts) */
	onboarding: {
		welcome: (settings: Text, help: Text, prefix: Text) =>
			md`## 👋 Thanks for adding inter·punct
inter·punct helps run your server: tickets, welcome messages, role buttons, ranks, autodelete rules, and games for your members.
- **Set it up:** ${settings} has every part in one place. You need Manage Server to change settings.
- **Find a command:** ${help}, or type / and pick one. Text commands start with ${prefix}.
-# Some parts need more permissions than the invite gives, like Manage Messages for autodelete. Each part's page says what it needs.`,
		openSettings: "Open settings",
		gettingStarted: "Getting started",
		support: "Support server",
		inviteDescription: "Get the link to add inter·punct to a server.",
		inviteExamples: ["invite"],
		// prettier-ignore
		invite: md`Add inter·punct to a server where you have Manage Server. It posts where to start in the server's system channel.`,
		add: "Add inter·punct",
	},
	/** the guides and other pages that aren't a command's (pages.ts; docs text) */
	pages: {
		helpStart: {
			title: "Getting started",
			summary:
				"Add inter·punct to your server and run your first command",
			body: `## Getting started

### Add inter·punct
Add {Interpunct} with [the invite link](<https://interpunct.info/invite>). You need Manage Server on the server you add it to.

{Interpunct} then posts where to start in the server's system channel (the channel where Discord says who joined), with an Open settings button. It posts nothing when the server has no system channel, when {Interpunct} can't post there, or when {Interpunct} was on the server before.

The invite only asks to see channels and send messages. Some features need more. When you set up a feature, give {Interpunct} its permissions in Server Settings → Roles, or in a channel's permissions:
- Autodelete and {Command|purge}: Manage Messages in the channel.
- Tickets: Manage Channels, plus Add Reactions and Manage Messages in the channel with the invitation message.
- Quickrank and role buttons: Manage Roles, and {Interpunct}'s highest role must be above the roles it gives.
- {Command|slowmode}: Manage Channels.
- Autoban: Ban Members, and {Interpunct}'s highest role must be above the roles of the members it bans.
- {Command|emoji}: Manage Expressions.

### Run a command
Type \`/\` in a channel and pick a command from the list, for example {Command|help}.

Many commands also work as text commands: type \`ip!\` and the command, like \`ip!help\`. Some commands only exist as text commands; their help pages say so. To change the \`ip!\` prefix, open {Command|settings}, then General. If you forget your prefix, mention {Interpunct} instead of typing it: \`@inter·punct settings\`

### On a message or a member
Right-click a message or a member's name (on a phone, hold it), then **Apps**, for {Interpunct}'s commands on it: **Edit message**, **View source**, **Remind me about this**, **Give rank**, **Challenge to a game** and more. Discord shows each only to members whose permissions let them use it.

### Who can change settings
Commands that change {Interpunct}'s settings need Manage Server. Each command's help page says what it needs.

### Get help
{CmdSummary|diagnose}
Ask on [the support server](<https://interpunct.info/support>).

### Turn things off
- Fun commands and games are on by default. Turn them off in {Command|settings} → General.
- To hide text command error messages from members, choose who sees them in {Command|settings} → General.`,
		},
		index: {
			title: "inter·punct",
			summary:
				"A Discord bot for tickets, autodelete, role buttons and games",
			/** the home page's first paragraph: the website shows it above its buttons */
			intro: HOME_INTRO,
			/** the home page's links: the website shows them after its topics */
			links: HOME_LINKS,
			body: `## inter·punct
${HOME_INTRO}

[Add inter·punct to your server](<https://interpunct.info/invite>)

{LinkSummary|/help/start}
{LinkSummary|/help}

### Links
${HOME_LINKS}`,
		},
		privacy: {
			title: "Privacy",
			summary: "Privacy Policy",
			body: `## Privacy Policy

Last updated ${POLICY_UPDATED}. {Interpunct} is run by pfg. Contact: ${CONTACT} or [the support server](<https://interpunct.info/support>).

### What we store
- Server, channel, role and user IDs that features need (for example which roles a rank gives, who opened a ticket, who is playing a game).
- Settings and text that server admins configure: prefix, channels, roles, autodelete rules, welcome and goodbye messages, pinned messages, custom commands and quote list links, ticket settings and messages, panels.
- Panels you save to your own account (your user ID and the panel).
- The questions you turned off with Don't ask again, per server (your user ID and which question), until the bot leaves the server.
- Game boards for button games (player IDs and moves), so the buttons keep working; deleted after 90 days without use.
- Reminders: the text you asked to be reminded about, your user ID and the time, until the reminder is delivered. Scheduled deletions: message and channel IDs and the time.
- Error reports: what went wrong and the IDs involved, never message content. Kept 30 days.
- Usage statistics: how often each command is used and by how many servers per day. No IDs.
- Server logs: which command was used, with server, channel and user IDs, never message content. Kept up to 30 days.

### Message content
{Interpunct} reads messages to run features a server's admins turned on: commands, autodelete rules, ticket transcripts and word games. It does not store message content, except text you explicitly give it to keep (reminders and the settings above). Ticket transcripts are posted to a channel in your own server and are not stored by us. Message content is not used to train AI models and is not sold or shared.

### Where data is stored
On our server at ${HOSTING}, with encrypted off-site backups kept for 60 days.

### Who data is shared with
- Discord, to run the bot.
- Bot listing sites (top.gg, discord.bots.gg): the number of servers only.
- When you use a command that needs an outside service, that service receives what the command needs: speedrun.com (the game you look up), Open Trivia Database (a trivia question request, no user data), pastebin.com (the list you link), inspirobot.me (an image request, no user data).

### Deleting data
- When {Interpunct} is removed from a server, that server's settings, server panels, scheduled events, error reports and the questions its members turned off are deleted about 10 minutes later, once Discord confirms the bot is no longer in the server (so a Discord outage or a quick re-invite deletes nothing). Copies in backups expire within 60 days.
- To have your data deleted or to get a copy, email ${CONTACT} or ask on the support server.

### Other
- {Interpunct} does not use cookies.
- You must meet Discord's minimum age to use {Interpunct}.
- Changes to this policy are announced on the support server.
`,
		},
		tos: {
			title: "Terms of Service",
			summary: "Terms of Service",
			body: `## Terms of Service

Last updated ${POLICY_UPDATED}. These terms apply to everyone who uses {Interpunct}. By using the bot, you agree to them. Discord's Terms of Service and Community Guidelines also apply.

### Acceptable use
- Use the bot to help run your server and to have fun.
- Don't use the bot to break the law or Discord's Terms of Service.
- Don't use the bot to spam or raid, and don't try to attack, overload or exploit it. Report security problems to ${SECURITY_CONTACT}.

### Your content
Server admins are responsible for the content they configure, such as welcome messages, custom commands and pinned messages.

### Availability
- The bot is provided as is. It may be unavailable at times, and features may change or be removed.
- We may block any user or server from using the bot.
- We may update these terms; changes are announced on [the support server](<https://interpunct.info/support>).

### Privacy
See {LinkDocs|/privacy}.

### No warranty
THE SERVICE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT ${""}LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. ${""}IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, ${""}WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE ${""}SERVICE OR THE USE OR OTHER DEALINGS IN THE SERVICE.

### Contact
${CONTACT}
`,
		},
		updates: {
			title: "Updates",
			summary: "What changed in inter·punct, newest first",
			body: `## Updates

{LinkSummary|/updates/2021-05-30}
{LinkSummary|/updates/2020-07-30}
{LinkSummary|/updates/2020-03-12}
{LinkSummary|/updates/ipv3}`,
		},
		updates20210530: {
			title: "2021-05-30: buttons",
			summary:
				"Role buttons, button panels, and every game moved to buttons",
			body: `## 2021-05-30: buttons

{Screenshot|https://i.imgur.com/2uXFcqX.png|inter·punct's calculator, a message of buttons}

Create buttons that give roles, and panels of buttons:
{LinkSummary|/help/buttons}

Every game now uses buttons instead of reactions:
{LinkSummary|/help/games}

A new fun command:
{CmdSummary|calculator}

A new game:
{CmdSummary|infinite tictactoe}`,
		},
		updates20200312: {
			title: "2020-03-12: circlegame",
			summary: "A new two-player game and the award command",
			body: `## 2020-03-12: circlegame

A new two-player game:
{CmdSummary|circlegame}

A new fun command:
{CmdSummary|award}`,
		},
		updates20200730: {
			title: "2020-07-30: tickets",
			summary: "Tickets and the randomword game",
			body: `## 2020-07-30: tickets

Tickets: members can open a private channel to talk to your staff.
{LinkSummary|/help/ticket}

A new game:
{CmdSummary|randomword}`,
		},
		updatesIpv3: {
			title: "2020-03-07: version 3",
			summary: "Quickrank, autodelete, new games and a new website",
			body: `## 2020-03-07: inter·punct version 3

Many new commands, and better versions of old ones. If something is confusing, ask on [the support server](<https://interpunct.info/support>).

### New commands
{LinkSummary|/help/quickrank}
{LinkSummary|/help/autodelete}
{CmdSummary|connect4}
{CmdSummary|remindme}
{CmdSummary|trivia}
{CmdSummary|minesweeper}
{CmdSummary|members}
{CmdSummary|slowmode}
{CmdSummary|speedrun wr}
{CmdSummary|stats}

### Other changes
- {Command|purge} is much faster.
- A new website.
- Many smaller changes.`,
		},
		errorsPerm: {
			title: "Permissions",
			summary: "Fixing missing permissions and role order",
			body: `## Permissions
Some commands need you, {Interpunct}, or both to have a permission. Server admins give permissions in Server Settings → Roles, or for one channel in the channel's settings → Permissions.

To give or remove a role, the role must also be below the highest role of whoever gives it: below your highest role for you, and below {Interpunct}'s highest role for {Interpunct}. Drag roles in Server Settings → Roles to change their order.

{LinkSummary|/errors/perm/manage-roles}
{LinkSummary|/errors/theirperms/manage-roles/not-high-enough}
{LinkSummary|/errors/ourperms/manage-roles}
{LinkSummary|/errors/ourperms/manage-roles/not-high-enough}`,
		},
		errorsPermManageRoles: {
			overview:
				"You need the Manage Roles permission to use this command.",
			detail: "Ask a server admin to give you a role with Manage Roles.",
		},
		errorsTheirpermsManageRolesNotHighEnough: {
			overview:
				"You can't give that role: it isn't below your highest role.",
			detail: "A server admin can move your highest role above it, in Server Settings → Roles.",
		},
		errorsOurpermsManageRoles: {
			overview:
				"inter·punct needs the Manage Roles permission to do that.",
			detail: "Give {Interpunct} a role with Manage Roles, in Server Settings → Roles.",
		},
		errorsOurpermsManageRolesNotHighEnough: {
			overview:
				"inter·punct can't give that role: the role must be below inter·punct's highest role.",
			detail: "In Server Settings → Roles, drag {Interpunct}'s role above the roles it should give.",
		},
		helpAdministration: {
			title: "Administration",
			summary: "Purge messages and ban members by name",
			body: `## Administration

{CmdSummary|purge}
{LinkSummary|/help/autoban}

See also {LinkDocs|/help/autodelete}, to delete messages automatically.`,
		},
		errorsPms: {
			overview: "This command only works in a server, not in DMs.",
			detail: "",
		},
		errorsHelpPathNotFound: {
			overview: "There's no help page with that name.",
			detail: "To see every topic, use {Command|help}.",
		},
		about: {
			title: "About inter·punct",
			summary:
				"Who runs inter·punct, how to add it to your server, and where to get help.",
			body: `{Interpunct} is a Discord bot that helps you run a server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. To see everything it can do, use {Command|help}.

### Add it to your server
[Invite inter·punct](<https://interpunct.info/invite>).
The invite asks only for the permissions most servers need. Some features need more: {LinkDocs|/help/start} lists them.

### Get help
Ask on [the support server](<https://interpunct.info/support>).

### Source code
[pfgithub/interpunctbot on GitHub](<https://github.com/pfgithub/interpunctbot>)`,
		},
	},
	/** the /arg pages and argument error pages (arg-pages.ts; docs text) */
	argPages: {
		arg: {
			title: "Using commands",
			summary:
				"How to give channels, roles, users, times and other values to commands.",
			body: `## Using commands
Commands take values after their name, separated by spaces, in the order the command's usage shows. When you use a slash command, Discord asks for each value separately; the pages below matter most for text commands.

{LinkSummary|/arg/channel}
{LinkSummary|/arg/role}
{LinkSummary|/arg/user}
{LinkSummary|/arg/emoji}
{LinkSummary|/arg/duration}
{LinkSummary|/arg/number}
{LinkSummary|/arg/enum}
{LinkSummary|/arg/word}

When a value is missing or wrong, {Interpunct} replies with the command's usage, what went wrong, and links to the command's page and to the page about the error.`,
		},
		argChannel: {
			title: "Channels",
			summary: "Give a channel by mentioning it or by its ID.",
			body: `## Channels
Type # and pick the channel, or paste its ID (right-click the channel → Copy Channel ID; needs Developer Mode in Discord's Advanced settings). Typing the channel's name without # doesn't work. The channel must be on this server, and threads aren't allowed.

### Examples
{Example|slowmode 10s {Mention|#general}}
{Example|slowmode 10s 674791207544684577}

### Errors
{LinkSummary|/arg/channel/not-found}
{LinkSummary|/arg/channel/thread-not-allowed}`,
		},
		argChannelNotFound: {
			overview:
				"This needs a channel. Type # and pick the channel, or use its ID.",
			detail: "The channel must be on this server. inter·punct can't find channels by name.",
		},
		argChannelThreadNotAllowed: {
			overview:
				"This needs a channel, not a thread. Pick the channel the thread is in.",
			detail: "",
		},
		argRole: {
			title: "Roles",
			summary: "Give a role by mentioning it, by its name, or by its ID.",
			body: `## Roles
Mention the role, type its name, or paste its ID. A name doesn't depend on case and may start with @. If no role has exactly that name, {Interpunct} looks for a role with a similar name.

The role is always the last value in a command: everything after the other values is read as the role.

### Examples
{Example|members {Mention|@Moderators}}
{Example|members moderators}
{Example|members mod}

### Errors
{LinkSummary|/arg/role/not-found}`,
		},
		argRoleNotFound: {
			overview:
				"Couldn't find that role. Mention it, type its exact name, or use its ID.",
			detail: "",
		},
		argUser: {
			title: "Users",
			summary: "Give a user by mentioning them or by their ID.",
			body: `## Users
Type @ and pick the user, or paste their user ID. Typing a username without @ doesn't work.

### Examples
{Example|rank {Mention|@member} sub-10}

### Errors
{LinkSummary|/arg/user/not-found}`,
		},
		argUserNotFound: {
			overview:
				"This needs a user. Type @ and pick them, or use their user ID.",
			detail: "",
		},
		argEmoji: {
			title: "Emojis",
			summary: "Give one of this server's custom emojis.",
			body: `## Emojis
Pick the emoji from the emoji menu, or paste its ID. It has to be a custom emoji from this server; Discord's built-in emojis and emojis from other servers don't work.

To get an emoji's ID, send it with a backslash in front, like \`\\:pog:\`. Discord shows text like \`<:pog:443555771972845568>\`; the number is the ID.

### Examples
{Example|emoji {Emoji|sub10}}

### Errors
{LinkSummary|/arg/emoji/not-found}`,
		},
		argEmojiNotFound: {
			overview:
				"This needs a custom emoji from this server. Pick it from the emoji menu or use its ID.",
			detail: "",
		},
		argDuration: {
			title: "Times",
			summary: "Give a length of time, like 10s, 5m or 1h 30m.",
			body: `## Times
Write a number followed by a unit, like \`10s\`, \`5 minutes\` or \`1.5h\`. Combine several, with or without commas: \`1h 30m\`, \`2 days, 3 hours\`.

### Examples
{Example|remindme 10 minutes take the cake out}
{Example|remindme 1d 12h renew the server boost}
{Example|slowmode 30s {Mention|#general}}

### Units
{LinkSummary|/arg/duration/units}

### Errors
{LinkSummary|/arg/duration/not-found}
{LinkSummary|/arg/duration/bad-unit}
{LinkSummary|/arg/duration/in-the-past}`,
		},
		argDurationUnits: {
			title: "Time units",
			summary: "The units you can use in a length of time.",
			body: `## Time units
Units don't depend on case. Each line lists every spelling that works.

- Milliseconds: ms, millisecond, milliseconds
- Seconds: s, sec, secs, second, seconds
- Minutes: m, min, mins, minute, minutes
- Hours: h, hr, hrs, hour, hours
- Days: d, day, days
- Weeks: w, week, weeks
- Months (30.44 days): mo, month, months
- Years (365.24 days): y, yr, year, years`,
		},
		argDurationNotFound: {
			overview: "This needs a length of time, like 10s, 5m or 1h.",
			detail: "",
		},
		argDurationBadUnit: {
			overview:
				"That isn't a unit of time. Use s, m, h, d, w, mo or y, like 10m.",
			detail: "{LinkSummary|/arg/duration/units}",
		},
		argDurationInThePast: {
			overview:
				"That time is negative. Use a positive length of time, like 10m.",
			detail: "",
		},
		argNumber: {
			title: "Numbers",
			summary: "Give a number, like 25.",
			body: `## Numbers
Write the number with digits, like \`25\`. Each command says which numbers it accepts.

### Examples
{Example|purge 25}

### Errors
{LinkSummary|/arg/number/not-found}`,
		},
		argNumberNotFound: {
			overview: "This needs a number, written with digits, like 25.",
			detail: "",
		},
		argEnum: {
			title: "Choices",
			summary: "Pick one of a command's listed options.",
			body: `## Choices
Some values are one of a few words, like \`enable\` or \`disable\`. The command's usage lists them. Case doesn't matter.

### Errors
{LinkSummary|/arg/enum/not-found}`,
		},
		argEnumNotFound: {
			overview:
				"That isn't one of the options here. The command's usage lists them.",
			detail: "",
		},
		argWord: {
			title: "Words",
			summary: "Give a single word with no spaces.",
			body: `## Words
Some values are one word: everything up to the next space.

### Errors
{LinkSummary|/arg/word/not-found}
{LinkSummary|/arg/word/invalid}`,
		},
		argWordNotFound: {
			overview: "This needs a value, written as one word with no spaces.",
			detail: "",
		},
		argWordInvalid: {
			overview:
				"That isn't a value this command takes here. The command's page says what goes there.",
			detail: "",
		},
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		help: typeof en;
	}
}
