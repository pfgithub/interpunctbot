// Settings: /set and `ip!set …`, turning fun on or off, and the help page that lists them
// (/help/configuration).

import { slashGroup, type Feature } from "../../framework";
import { commands } from "./commands";

export const settings: Feature = {
	name: "settings",
	commands,
	slashGroups: [
		slashGroup("set", "Change inter·punct's settings for this server."),
	],
	docsPages: [
		{
			path: "/help/configuration",
			title: "Configuration",
			summary:
				"Set the prefix, who manages inter·punct, and who sees error messages.",
			body: `{Title|Configuration}
These settings change how {Interpunct} works on your whole server. Changing them needs Manage Server or the bot manager role.

{Heading|Set it up}
1. To let a role besides admins change {Interpunct}'s settings, use {Command|set managebotrole}.
2. If your members use text commands, pick a prefix with {Command|set prefix}. The default is {Code|ip!}, and mentioning {Interpunct} always works too.
3. Choose who sees error messages from text commands with {Command|set showerrors}, and who is told about commands that don't exist with {Command|set showunknowncommand}.
4. Fun commands and games are on by default. Turn them off with {Command|fun}.

{Heading|Commands}
{CmdSummary|set prefix}
{CmdSummary|set managebotrole}
{CmdSummary|set showerrors}
{CmdSummary|set showunknowncommand}
{CmdSummary|fun}

{Heading|Common problems}
- You forgot the prefix: mention {Interpunct} instead, like {Code|@inter·punct set prefix ip!}.
- A text command does nothing: error messages may be hidden. Turn them back on with {Command|set showerrors} set to always.
- Slash commands always show their errors to the person who used them, whatever these settings say.`,
		},
	],
};
