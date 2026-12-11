import * as nr from "../NewRouter";
import { dgToDiscord } from "../parseDiscordDG";

nr.addDocsWebPage(
	"/help",
	"Help",
	"Every inter·punct command, by topic",
	`{Title|inter·punct help}
{Interpunct} helps you run a Discord server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Just added the bot? Start with {LinkDocs|/help/start}.

{Heading|Set up your server}
- {LinkDocs|/help/configuration}: the text command prefix, who can manage the bot, who sees error messages, turning fun commands off
- {LinkDocs|/help/messages}: post a message when someone joins or leaves
- {LinkDocs|/help/ticket}: let members open a private channel to talk to your staff
- {LinkDocs|/help/buttons}: buttons that give members a role, and panels of buttons
- {LinkDocs|/help/quickrank}: let moderators give a set of roles with one command or reaction
- {LinkDocs|/help/customcommands}: your own commands that reply with a message or a random quote
- {LinkDocs|/help/speedrun}: show a game's speedrun.com records and rules

{Heading|Moderate}
- {LinkDocs|/help/autodelete}: delete messages automatically, by channel, user, role or prefix
- {LinkDocs|/help/channels}: purge messages, set any slowmode, send to several channels, keep a message at the bottom
- {LinkDocs|/help/administration}: purge, and autoban members whose names contain certain words
- {LinkDocs|/help/emoji}: limit an emoji to members with certain roles

{Heading|Have fun}
- {LinkDocs|/help/games}: tic tac toe, connect 4, checkers, trivia and other games to play with buttons
- {LinkDocs|/help/fun}: reminders, votes, minesweeper and other small commands`,
);

nr.addDocsWebPage(
	"/help/start",
	"Getting started",
	"Add inter·punct to your server and run your first command",
	`{Title|Getting started}

{Heading|Add the bot}
Add {Interpunct} with the invite link: {Link|https://interpunct.info/invite}. You need Manage Server on the server you add it to.

The invite only asks to see channels and send messages. Some features need more: give {Interpunct} those permissions when you set the feature up (in Server Settings → Roles, or in a channel's permissions).
- Autodelete and {Command|purge}: Manage Messages in the channel.
- Tickets: Manage Channels, plus Add Reactions and Manage Messages in the channel with the invitation message.
- Quickrank and role buttons: Manage Roles, and {Interpunct}'s highest role must be above the roles it gives.
- {Command|slowmode set}: Manage Channels.
- Autoban: Ban Members, and {Interpunct}'s highest role must be above the members it bans.
- {Command|emoji restrict}: Manage Expressions.

{Heading|Run a command}
Type {Code|/} in a channel and pick a command from the list, for example {Command|help}.

Many commands also work as text commands: type {Code|ip!} and the command, like {Code|ip!help}. Some commands only exist as text commands; their help pages say so. To change the {Code|ip!} prefix, use {Command|set prefix}. If you forget your prefix, mention the bot instead of typing it: {Code|@inter·punct set prefix ip!}

{Heading|Who can change settings}
Commands that change the bot's settings need Manage Server, or the bot manager role ({Command|set managebotrole}). Each command's help page says what it needs.

{Heading|Turn things off}
- Fun commands and games are on by default. Turn them off with {Command|fun}.
- To hide text command error messages from members, use {Command|set showerrors}.

{Heading|Get help}
Ask on the support server: {Link|https://interpunct.info/support}`,
);

nr.addDocsWebPage(
	"/index",
	"inter·punct",
	"A Discord bot for tickets, autodelete, role buttons and games",
	`{Title|inter·punct}
{Interpunct} is a Discord bot that helps you run your server: tickets, autodelete rules, role buttons, welcome messages, and games your members can play together. It's made by pfg.

Add it to your server: {Link|https://interpunct.info/invite}

{LinkSummary|/help/start}
{LinkSummary|/help}

{Heading|Links}
- Support server: {Link|https://interpunct.info/support}
- Source code: {Link|https://github.com/pfgithub/interpunctbot}`,
);

// Quoted in the privacy policy: where the bot and its data are hosted.
const HOSTING = "Hetzner in Helsinki, Finland (EU)";
const POLICY_UPDATED = "2026-12-10";
const CONTACT = "interpunct@pfg.pw";
const SECURITY_CONTACT = "interpunct.security@pfg.pw";

nr.addDocsWebPage(
	"/privacy",
	"Privacy",
	"Privacy Policy",
	`{Title|Privacy Policy}

Last updated ${POLICY_UPDATED}. {Interpunct} is run by pfg. Contact: ${CONTACT} or the support server ({Link|https://interpunct.info/support}).

{Heading|What we store}
{List|Server, channel, role and user IDs that features need (for example which roles a rank gives, who opened a ticket, who is playing a game).|Settings and text that server admins configure: prefix, channels, roles, autodelete rules, welcome and goodbye messages, pinned messages, custom commands and quote list links, ticket settings and messages, panels.|Panels you save to your own account (your user ID and the panel).|Game boards for button games (player IDs and moves), so the buttons keep working; deleted after 90 days without use.|Reminders: the text you asked to be reminded about, your user ID and the time, until the reminder is delivered. Scheduled deletions: message and channel IDs and the time.|Error reports: what went wrong and the IDs involved, never message content. Kept 30 days.|Usage statistics: how often each command is used and by how many servers per day. No IDs.|Server logs: which command was used, with server, channel and user IDs, never message content. Kept up to 30 days.}

{Heading|Message content}
{Interpunct} reads messages to run features a server's admins turned on: commands, autodelete rules, ticket transcripts and word games. It does not store message content, except text you explicitly give it to keep (reminders and the settings above). Ticket transcripts are posted to a channel in your own server and are not stored by us. Message content is not used to train AI models and is not sold or shared.

{Heading|Where data is stored}
On our server at ${HOSTING}, with encrypted off-site backups kept for 60 days.

{Heading|Who data is shared with}
{List|Discord, to run the bot.|Bot listing sites (top.gg, discord.bots.gg): the number of servers only.|When you use a command that needs an outside service, that service receives what the command needs: speedrun.com (the game you look up), Open Trivia Database (a trivia question request, no user data), pastebin.com (the list you link), inspirobot.me (an image request, no user data).}

{Heading|Deleting data}
{List|When {Interpunct} is removed from a server, that server's settings, server panels, scheduled events and error reports are deleted about 10 minutes later, once Discord confirms the bot is no longer in the server (so a Discord outage or a quick re-invite deletes nothing). Copies in backups expire within 60 days.|To have your data deleted or to get a copy, email ${CONTACT} or ask on the support server.}

{Heading|Other}
{List|{Interpunct} does not use cookies.|You must meet Discord's minimum age to use {Interpunct}.|Changes to this policy are announced on the support server.}
`,
);

nr.addDocsWebPage(
	"/tos",
	"Terms of Service",
	"Terms of Service",
	`{Title|Terms of Service}

Last updated ${POLICY_UPDATED}. These terms apply to everyone who uses {Interpunct}. By using the bot, you agree to them. Discord's Terms of Service and Community Guidelines also apply.

{Heading|Acceptable use}
{List|Use the bot to help run your server and to have fun.|Don't use the bot to break the law or Discord's Terms of Service.|Don't use the bot to spam or raid, and don't try to attack, overload or exploit it. Report security problems to ${SECURITY_CONTACT}.}

{Heading|Your content}
Server admins are responsible for the content they configure, such as welcome messages, custom commands and pinned messages.

{Heading|Availability}
{List|The bot is provided as is. It may be unavailable at times, and features may change or be removed.|We may block any user or server from using the bot.|We may update these terms; changes are announced on the support server: {Link|https://interpunct.info/support}}

{Heading|Privacy}
See {LinkDocs|/privacy}.

{Heading|No warranty}
THE SERVICE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT ${""}LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. ${""}IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, ${""}WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE ${""}SERVICE OR THE USE OR OTHER DEALINGS IN THE SERVICE.

{Heading|Contact}
${CONTACT}
`,
);

nr.addDocsWebPage(
	"/updates",
	"Updates",
	"What changed in inter·punct, newest first",
	`{Title|Updates}

{LinkSummary|/updates/2021-05-30}
{LinkSummary|/updates/2020-07-30}
{LinkSummary|/updates/2020-03-12}
{LinkSummary|/updates/ipv3}`,
);

nr.addDocsWebPage(
	"/updates/2021-05-30",
	"2021-05-30: buttons",
	"Role buttons, button panels, and every game moved to buttons",
	`{Title|2021-05-30: buttons}

{Screenshot|https://i.imgur.com/2uXFcqX.png}

Create buttons that give roles, and panels of buttons:
{LinkSummary|/help/buttons}

Every game now uses buttons instead of reactions:
{LinkSummary|/help/games}

A new fun command:
{CmdSummary|calculator}

A new game:
{CmdSummary|infinite tictactoe}`,
);

nr.addDocsWebPage(
	"/updates/2020-03-12",
	"2020-03-12: circlegame",
	"A new two-player game and the award command",
	`{Title|2020-03-12: circlegame}

A new two-player game:
{CmdSummary|circlegame}

A new fun command:
{CmdSummary|award}`,
);

nr.addDocsWebPage(
	"/updates/2020-07-30",
	"2020-07-30: tickets",
	"Tickets and the randomword game",
	`{Title|2020-07-30: tickets}

Tickets: members can open a private channel to talk to your staff.
{LinkSummary|/help/ticket}

A new game:
{CmdSummary|randomword}`,
);

nr.addDocsWebPage(
	"/updates/ipv3",
	"2020-03-07: version 3",
	"Quickrank, autodelete, new games and a new website",
	`{Title|2020-03-07: inter·punct version 3}

Many new commands, and better versions of old ones. If something is confusing, ask on the support server: {Link|https://interpunct.info/support}

{Heading|New commands}
{LinkSummary|/help/quickrank}
{LinkSummary|/help/autodelete}
{CmdSummary|connect4}
{CmdSummary|remindme}
{CmdSummary|trivia}
{CmdSummary|minesweeper}
{CmdSummary|vote}
{CmdSummary|members}
{CmdSummary|slowmode set}
{CmdSummary|wr}
{CmdSummary|stats}

{Heading|Other changes}
- {Command|purge} is much faster.
- A new website.
- Many smaller changes.`,
);

nr.addDocsWebPage(
	"/404",
	"Page not found",
	"Page not found",
	"{Title|Page not found}\n\nThis page doesn't exist. See {LinkDocs|/help} for every command.",
);

nr.addDocsWebPage(
	"/errors/perm",
	"Permissions",
	"Fixing missing permissions and role order",
	`{Title|Permissions}
Some commands need you, {Interpunct}, or both to have a permission. Server admins give permissions in Server Settings → Roles, or for one channel in the channel's settings → Permissions. Commands that change the bot's settings also work for members with the bot manager role ({Command|set managebotrole}).

To give or remove a role, the role must also be below the highest role of whoever gives it: below your highest role for you, and below {Interpunct}'s highest role for the bot. Drag roles in Server Settings → Roles to change their order.

{LinkSummary|/errors/perm/manage-roles}
{LinkSummary|/errors/theirperms/manage-roles/not-high-enough}
{LinkSummary|/errors/ourperms/manage-roles}
{LinkSummary|/errors/ourperms/manage-roles/not-high-enough}`,
);

nr.addErrorDocsPage("/errors/perm/manage-roles", {
	overview: "You need the Manage Roles permission to use this command.",
	detail: "Ask a server admin to give you a role with Manage Roles.",
	mainPath: "/errors/perm",
});

nr.addErrorDocsPage("/errors/theirperms/manage-roles/not-high-enough", {
	overview: "You can't give that role: it isn't below your highest role.",
	detail: "A server admin can move your highest role above it, in Server Settings → Roles.",
	mainPath: "/errors/perm",
});

nr.addErrorDocsPage("/errors/ourperms/manage-roles", {
	overview: "I need the Manage Roles permission to do that.",
	detail: "Give {Interpunct} a role with Manage Roles, in Server Settings → Roles.",
	mainPath: "/errors/perm",
});

nr.addErrorDocsPage("/errors/ourperms/manage-roles/not-high-enough", {
	overview: "I can't give that role: it isn't below my highest role.",
	detail: "In Server Settings → Roles, drag {Interpunct}'s role above the roles it should give.",
	mainPath: "/errors/perm",
});

nr.addDocsWebPage(
	"/help/administration",
	"Administration",
	"Purge messages and ban members by name",
	`{Title|Administration}

{CmdSummary|purge}
{LinkSummary|/help/autoban}

See also {LinkDocs|/help/autodelete}, to delete messages automatically.`,
);

nr.addDocsWebPage(
	"/help/autoban",
	"Autoban",
	"Ban members whose names contain certain words, when they join",
	`{Title|Autoban}
When someone joins, {Interpunct} checks their name (their server nickname or display name, else their username). If it contains one of the autoban words (upper or lower case doesn't matter), {Interpunct} bans them.

{Interpunct} needs the Ban Members permission, and its highest role must be above the member's roles. If it can't ban someone, nothing tells you, so check that the permission is there.

{Emoji|warning} A short word matches many names: "bot" also bans "Abbott". Check the server's audit log to see who was banned.

{CmdSummary|autoban add}
{CmdSummary|autoban list}
{CmdSummary|autoban clear}`,
);

nr.addErrorDocsPage("/errors/pms", {
	overview: "This command only works in a server, not in DMs.",
	detail: "",
	mainPath: "/help",
});

nr.addErrorDocsPage("/errors/autoban/no-words", {
	overview:
		"Put the words on the lines after {Command|autoban add}, one word per line.",
	detail: `For example:
{ExampleUserMessage|autoban add
twitch.tv
discord.gg}`,
	mainPath: "/help/autoban",
});

nr.addErrorDocsPage("/errors/help-path-not-found", {
	overview:
		"That help page could not be found. To see every topic, use {Command|help}.",
	detail: "",
	mainPath: "/help/help/help",
});

nr.globalCommand(
	"/help/help/help", // hmm
	"help",
	{
		usage: "help {Optional|command}",
		description: "Show help for a command or topic, or the list of topics.",
		examples: [],
		perms: {},
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		cmd = "" + (cmd || "");
		const autoResolution = "/help/" + cmd.split(" ").join("/");

		const docsPage =
			nr.globalDocs[cmd || "/help"] ||
			nr.globalDocs[autoResolution] ||
			nr.globalDocs[
				nr.globalCommandNS[cmd.toLowerCase()]?.docsPath || ""
			] ||
			// framework commands (src/bot/framework) register their help by path
			nr.globalDocs[
				Object.entries(nr.globalCommandHelp).find(
					([, c]) => c.name === cmd.toLowerCase(),
				)?.[0] ?? ""
			];
		if (docsPage) {
			const bodyText = dgToDiscord(docsPage.body, info);
			await info.result(
				// dgToDiscord(`{Var|bodyText}\n\n{Bold|Full Help}: {Link|${url}}`) // concept
				(
					bodyText +
					"\n\n" +
					"**Full Help**: <" +
					nr.docsURL(docsPage.path) +
					(info.raw_interaction ? "" : "?syntax=text") +
					">"
				).replace(/\n\n+/g, "\n\n"),
			);
		} else {
			await info.docs("/errors/help-path-not-found", "error");
		}
	},
);
