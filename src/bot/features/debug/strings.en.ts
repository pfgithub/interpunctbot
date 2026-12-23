// The debug feature's text in English (plans/framework.md, "Text and locales").

import { defineCatalog, type Plain, md } from "../../framework/i18n";
import type { Text } from "../../framework/markup";

export const en = defineCatalog({
	/** the permissions test and /diagnose look for in a channel (channel-check.ts) */
	channelCheck: {
		/** the lines of what the bot lacks, then how to give it */
		lacking: (lines: Text) =>
			md`In this channel inter·punct doesn't have:\n${lines}\n-# Give them to inter·punct's role in Server Settings → Roles, or in this channel's permissions.`,
		// prettier-ignore
		sendMessages: md`- **Send Messages**, to answer text commands`,
		// prettier-ignore
		embedLinks: md`- **Embed Links**, for link previews and some replies`,
		// prettier-ignore
		addReactions: md`- **Add Reactions**, for games and tickets' reactions`,
		// prettier-ignore
		readMessageHistory: md`- **Read Message History**, to reply to messages`,
		// prettier-ignore
		manageMessages: md`- **Manage Messages**, for autodelete and purge`,
	},
	test: {
		description:
			"Check that inter·punct is online, and which permissions it lacks in this channel.",
		extendedDescription:
			"In a server, it lists the permissions {Interpunct} doesn't have in the channel that some commands need. It works in DMs too.",
		examples: ["test"],
		/** the answer, then what the bot lacks in the channel */
		onlineHere: (missing: Text) =>
			md`inter·punct is online and can reply here.\n${missing}`,
		// prettier-ignore
		online: md`inter·punct is online and can reply.`,
	},
	/** the hidden test commands' docs and answers */
	samples: {
		successDescription:
			"{Emoji|success} succeed. Note that success may return failure if it is passed any arguments.",
		// prettier-ignore
		success: md`success`,
		errorDescription: "{Emoji|failure} Error :(",
		failure: "failure",
		warnDescription: "{Emoji|warning} warn :(",
		// prettier-ignore
		warning: md`warning`,
		crashDescription: "Crash the bot",
		spookyDescription: "spooky",
		// prettier-ignore
		spooky: md`spooky`,
		boo: "Boo!",
		/** what Boo! answers, over the sample select */
		// prettier-ignore
		ghost: md`👻`,
		hi: "Hi!",
		bye: "Bye",
		byeDescription: "desc",
		hmm: "Hmm",
		hmmDescription: "woah",
		placeholder: "default",
		/** what the sample select says back */
		youChose: (values: readonly string[]) =>
			md`You chose: ${values.join(", ")}`,
		/** the TESTSAFEMODE buttons' message, with the time */
		fancy: (now: number) => md`fancy! a message! neat! ${now}`,
		error: "× error :/",
		succeed: "✓ succeed :)",
		inertMenuDescription: "inertmenu",
		// prettier-ignore
		inertMenu: md`inertmenu`,
		/** the inert menu's category buttons, in rows */
		categories: [
			["Configuration", "Games", "Tickets", "Emoji", "Messages"],
			["Channels", "Administration", "Custom Commands", "Log", "Fun"],
			["speedrun.com", "Quickrank", "Autodelete"],
		],
		fullHelp: "Full help",
		/** what the old help2 says */
		useInertMenu: (call: Text) => md`Use ${call}.`,
	},
	restart: {
		description: "Restart this bot process; the launcher starts it again.",
		/** the bot owner's restart message, with the loading emoji */
		restarting: (loading: Text) => md`${loading} Restarting…`,
		/** the same message once a bot process is ready again */
		restarted: (success: Text, duration: Plain | string) =>
			md`${success} Bot restarted in ${duration}.`,
	},
	diagnose: {
		description:
			"Show this server's ID and where to get help with inter·punct's setup.",
		extendedDescription:
			"Anyone can use it, and only they see the answer. It lists the permissions {Interpunct} lacks in the channel, and, for the parts set up on the server (like autodelete rules or tickets), where to get help with them, each with a button that opens it. Give the server ID when you ask for help on the support server. There is no text form.",
		// prettier-ignore
		heading: md`## Diagnostics`,
		/** the server's ID, with its shard when known, at the bottom */
		server: (guildId: string, shard: number | undefined) =>
			shard === undefined
				? md`-# Server ID \`${guildId}\``
				: md`-# Server ID \`${guildId}\` · shard ${shard}`,
		thisChannel: (missing: Text) => md`### This channel\n${missing}`,
		// prettier-ignore
		support: md`### Support server\nIf you need help with the bot, ask on [the support server](<https://interpunct.info/support>).`,
	},
});

declare module "../../framework/i18n" {
	interface Catalog {
		debug: typeof en;
	}
}
