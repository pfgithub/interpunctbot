// The settings feature's text in English (plans/framework.md, "Text and locales").

import {
	defineCatalog,
	md,
	plain,
	type Plain,
	type PlainLike,
} from "../../framework/i18n";
import type { Text } from "../../framework/markup";

export const en = defineCatalog({
	/** /settings' first page */
	home: {
		/** the heading: the server's name and the example of an area's own command */
		heading: (server: Text | Plain | string, example: Text) =>
			md`## inter·punct settings\n-# For ${server}. Each one's own command opens it too, like ${example}.`,
		/** in the heading, when the server's name isn't known */
		thisServer: "this server",
		/** an area's line: its icon and name, then its summary or what it's for */
		area: (icon: string, name: PlainLike, line: Text | Plain | string) =>
			md`${icon} **${name}**\n-# ${line}`,
		/** the button that opens an area from another message (help's Open) */
		openArea: (name: Plain | string): Plain => plain`Open ${name}`,
		/** what a member tried, when they may not open an area ("You need … to open Tickets") */
		openAction: (name: Plain | string): Plain => plain`open ${name}`,
	},
	/** the General area */
	general: {
		name: "General",
		about: "The prefix, who can change settings, error messages, fun.",
		/** its line on the first page */
		summary: (prefix: string, fun: boolean): Plain =>
			fun
				? plain`Prefix ${prefix} · fun on`
				: plain`Prefix ${prefix} · fun off`,
		/** the prefix and an example of a command typed with it, in code style */
		prefix: (prefix: Text, example: Text) =>
			md`**Prefix:** ${prefix}\n-# Typed before text commands, like ${example}. Mentioning inter·punct always works too.`,
		change: "Change",
		// prettier-ignore
		whoCanChange: md`**Who can change settings:** members with Manage Server.\n-# A server admin gives it to a role in Server Settings → Roles.`,
		// prettier-ignore
		goneWrong: md`**Text commands that go wrong**\n-# Who sees an error, and who is told a command doesn't exist. Slash commands always tell the person who used them.`,
		errors: "Errors",
		unknownCommands: "Unknown commands",
		/** a who-sees option: the select's name and the option's */
		audienceOption: (what: Plain, label: Plain): Plain =>
			plain`${what}: ${label}`,
		everyone: "Everyone",
		everyoneDescription: "The default",
		admins: "Admins",
		adminsDescription: "Members with Manage Server",
		nobody: "Nobody",
		nobodyDescription: "Nothing is said",
		fun: (on: boolean) =>
			on
				? md`**Fun commands and games:** on\n-# Games already posted keep working either way.`
				: md`**Fun commands and games:** off\n-# Games already posted keep working either way.`,
		turnOff: "Turn off",
		turnOn: "Turn on",
		/** the prefix form */
		prefixTitle: "Prefix",
		prefixLabel: "Prefix for text commands",
		prefixDescription:
			"Like ! or ip! (the default). Spaces at the ends are removed.",
		// prettier-ignore
		prefixMention: md`-# If people forget it, mentioning inter·punct works as a prefix whatever it is.`,
		// prettier-ignore
		prefixEmpty: md`The prefix can't be empty.`,
	},
	/** /settings' docs */
	command: {
		description:
			"Everything inter·punct is set up with on this server, in one panel: welcome messages, tickets, ranks, autodelete, saved replies, role buttons, and the prefix and other general settings.",
		slashDescription:
			"Everything inter·punct does on this server, in one panel: welcome messages, tickets, ranks and more.",
	},
	/** what the old /set commands answer */
	removed: {
		/** where the old settings are now */
		general: (settings: Text) => md`Open ${settings}, then **General**.`,
		// prettier-ignore
		noBotManagerRole: md`There's no bot manager role: changing my settings needs the **Manage Server** permission, which a server admin gives to a role in Server Settings → Roles.`,
	},
	/** the Configuration help page (docs markup) */
	page: {
		title: "Configuration",
		summary:
			"One panel for everything inter·punct is set up with on your server.",
		short: `{Title|Configuration}
{Command|settings} opens a private panel with everything {Interpunct} is set up with on your server. Each part shows where it stands, and its → button opens it:
- Welcome and goodbye messages
- Tickets
- Ranks
- Autodelete
- Messages kept at the bottom
- Autoban
- Saved replies
- Role buttons
- General

Changing them needs Manage Server.

Each part's own command opens its page directly too: {Command|messages}, {Command|ticket}, {Command|quickrank}, {Command|autodelete}, {Command|pinbottom}, {Command|autoban}, {Command|command}, {Command|panel}.

{Heading|General}
The General page has the settings for the whole bot:
- The prefix for text commands. The default is {Code|ip!}, and mentioning {Interpunct} always works too.
- Who sees error messages from text commands, and who is told about commands that don't exist.
- Fun commands and games, on or off.

{Heading|Common problems}
- You forgot the prefix: mention {Interpunct} and type settings, like {Code|@inter·punct settings}.
- A text command does nothing: error messages may be hidden. Turn them back on in General.
- Slash commands always show their errors to the person who used them, whatever these settings say.`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		settings: typeof en;
	}
}
