import * as nr from "../NewRouter";
import { dgToDiscord } from "../parseDiscordDG";

nr.addDocsWebPage(
	"/help",
	"Help",
	"interpunct bot commands",
	`{Title|inter·punct bot}

{LinkSummary|/help/configuration}
{LinkSummary|/help/games}
{LinkSummary|/help/buttons}
{LinkSummary|/help/ticket}
{LinkSummary|/help/emoji}
{LinkSummary|/help/messages}
{LinkSummary|/help/channels}
{LinkSummary|/help/administration}
{LinkSummary|/help/customcommands}
{LinkSummary|/help/fun}
{LinkSummary|/help/speedrun}
{LinkSummary|/help/quickrank}
{LinkSummary|/help/autodelete}`,
);

nr.addDocsWebPage(
	"/index",
	"Home",
	"Website homepage",
	`{Title|Inter·punct Bot}
Interpunct is a discord bot developed by {Atmention|pfg#4865}

Invite to your server: {Link|https://interpunct.info/invite/}

{LinkSummary|/help}

{Heading|Links}
{Link|https://top.gg/bot/433078185555656705}
{Link|https://discord.bots.gg/bots/433078185555656705}

Invite {Link|https://interpunct.info/invite/}
Invite (no slash commands) {Link|https://interpunct.info/invite_no_slash/}

{Screenshot|https://top.gg/api/widget/433078185555656705.png}`,
);

// OWNER: set before the deploy, to the provider and region actually used.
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
{List|Discord, to run the bot.|Bot listing sites (top.gg, discord.bots.gg): the number of servers only.|When you use a command that needs an outside service, that service receives what the command needs: speedrun.com (the game you look up), Open Trivia Database (a trivia question request, no user data), pastebin.com (the list you link), inspirobot.me (an image request, no user data), Google Firebase Dynamic Links (editmsg: the text of the message being edited, to make a short link to the message editor).}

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
THE SERVICE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT ${""
}LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. ${""
}IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, ${""
}WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE ${""
}SERVICE OR THE USE OR OTHER DEALINGS IN THE SERVICE.

{Heading|Contact}
${CONTACT}
`,
);

nr.addDocsWebPage(
	"/updates",
	"Updates",
	"bot updates",
	`{Heading|Bot Updates}

{LinkSummary|/updates/2021-05-30}
{LinkSummary|/updates/2020-07-30}
{LinkSummary|/updates/2020-03-12}
{LinkSummary|/updates/ipv3}`,
);

nr.addDocsWebPage(
	"/updates/2021-05-30",
	"update 2021-05-30",
	"update 2021-05-30",
	`{Title|The Button Update 2021-05-30}

{Screenshot|https://i.imgur.com/2uXFcqX.png}

Create buttons and button panels!
{LinkSummary|/help/buttons}

All games have been updated to use new buttons
{LinkSummary|/help/games}

New fun command
{CmdSummary|calculator}

New game
{CmdSummary|infinite tictactoe}
	`,
);

nr.addDocsWebPage(
	"/updates/2020-03-12",
	"update 2020-03-12",
	"update 2020-03-12",
	`{Title|Update 2020-03-12}

Adds a new two-player game
{CmdSummary|circlegame}

Adds a new fun command
{CmdSummary|award}`,
);

nr.addDocsWebPage(
	"/updates/2020-07-30",
	"update 2020-07-30",
	"update 2020-07-30",
	`{Title|2020-07-30}

Adds ticket stuff

{LinkSummary|/help/ticket}
{CmdSummary|randomword}`,
);

nr.addDocsWebPage(
	"/updates/ipv3",
	"ipv3 update",
	"ipv3 update",
	`{Title|2020-03-07, Interpunct version 3}

Adds many new things and improves the experience of some old things. There are still lots of messages that haven't been written yet or are slightly confusing, if you have any issues, ask on the {Link|https://interpunct.info/support|Support Server}.

{Heading|New Commands}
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

{Heading|Other Things}
The purge command is now significantly faster
This website is completely new.
Also there are lots of other minor changes.`,
);

nr.addDocsWebPage(
	"/404",
	"404",
	"Not found",
	"{Heading|Uh oh!}\n\n404 not found.",
);

nr.addDocsWebPage(
	"/errors/perm",
	"Permissions",
	"Permission errors",
	`{Title|Permission errors}
Some commands need you, {Interpunct}, or both to have a permission. Server admins can give permissions in Server Settings → Roles, or for one channel in the channel's settings. Bot management commands also work for people with the bot manager role ({Command|set managebotrole}).

{LinkSummary|/errors/perm/manage-roles}
{LinkSummary|/errors/theirperms/manage-roles/not-high-enough}
{LinkSummary|/errors/ourperms/manage-roles}
{LinkSummary|/errors/ourperms/manage-roles/not-high-enough}`,
);

nr.addErrorDocsPage("/errors/perm/manage-roles", {
	overview: "You need permission to Manage Roles to use this command.",
	detail:
		"This command requires that you have the Manage Roles permission to use it.",
	mainPath: "/errors/perm",
});

nr.addErrorDocsPage("/errors/theirperms/manage-roles/not-high-enough", {
	overview: "You don't have permission to manage the role you are asking me to manage.",
	detail:
		"Your highest role needs to be higher than the role you are trying to manage.",
	mainPath: "/errors/perm",
});

nr.addErrorDocsPage("/errors/ourperms/manage-roles", {
	overview: "{Interpunct} needs permission to Manage Roles to use this command.",
	detail:
		"This command requires that {Interpunct} has the Manage Roles permission to use it.",
	mainPath: "/errors/perm",
});

nr.addErrorDocsPage("/errors/ourperms/manage-roles/not-high-enough", {
	overview: "{Interpunct}'s highest role needs to be higher than the role for me to use it.",
	detail:
		"Increase my highest role.",
	mainPath: "/errors/perm",
});

nr.addDocsWebPage(
	"/help/administration",
	"Administration",
	"commands to help administration",
	`{Title|Administration}

{Interpunct} has a few commands for helping with administration

{CmdSummary|purge}
{LinkSummary|/help/autoban}`,
);

nr.addDocsWebPage(
	"/help/autoban",
	"Autoban",
	"commands to automatically ban users",
	`{Title|Autoban}

{CmdSummary|autoban add}
{CmdSummary|autoban list}
{CmdSummary|autoban clear}`,
);

nr.addErrorDocsPage("/errors/pms", {
	overview: "This command can only be used in a server, not in DMs.",
	detail: "",
	mainPath: "/help",
});

nr.addErrorDocsPage("/errors/autoban/no-words", {
	overview: "List the words after {Command|autoban add}, one per line, starting on the line after the command.",
	detail: "",
	mainPath: "/help/autoban",
});

nr.addErrorDocsPage("/errors/help-path-not-found", {
	overview:
		"That help page could not be found. For all help, use {Command|help}",
	detail: "",
	mainPath: "/help/help/help",
});

/*
errors should look like this:

I don't understand the unit you provided.
Usage: `ip!remindme <when> [message]`
> Error Help: https://interpunct.info/errors/arg/duration/bad-unit
> Duration Help: https://interpunct.info/arg/duration
> Command Help: https://interpunct.info/help/fun/remindme

maybe even put it in an embed

first implement the error pairing thing so when the original message is deleted, the error goes away too

Error!
] body
] clean [links like this](https://)
footer: For more help, join the support server. https://interpunct.info/support

*/

nr.globalCommand(
	"/help/help/help", // hmm
	"help",
	{
		usage: "help {Optional|command}",
		description: "Bot help",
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
			];
		if (docsPage) {
			const bodyText = dgToDiscord(docsPage.body, info);
			await info.result(
				// dgToDiscord(`{Var|bodyText}\n\n{Bold|Full Help}: {Link|${url}}`) // concept
				(
					bodyText +
					"\n\n" +
					"**Full Help**: <" + nr.docsURL(docsPage.path) +
					">"
				).replace(/\n\n+/g, "\n\n"),
			);
		} else {
			await info.docs("/errors/help-path-not-found", "error");
		}
	},
);
