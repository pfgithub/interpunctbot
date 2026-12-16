// What help shows first: the topics, in categories. /help opens on these categories, each
// category lists its topics (a docs page each, with its title and summary), and the
// website's help page lists the same categories (helpHomePage below), so Discord and the
// website can't list different topics. The drift check (src/bot/site/drift.ts) checks every
// path and command here exists.

import { docsPage, type RunnerPerm } from "../../framework";
import type { Area } from "../settings/home";

export type HelpTopic = {
	/** its docs page */
	path: string;
	/** what help calls it, when it's a command's page (titled with the command's name) */
	title?: string;
	/** the settings area it's about, when its page doesn't say (a command's page) */
	panel?: Area;
	/** the slash command it's used through, shown as a clickable mention ("ticket") */
	command?: string;
	/**
	 * who can use it, when it's for server staff: members without it don't see the topic
	 * in Discord (the website lists every topic)
	 */
	staff?: RunnerPerm;
};

export type HelpCategory = {
	/** in custom ids and the website's anchor: letters only */
	id: string;
	icon: string;
	name: string;
	about: string;
	topics: HelpTopic[];
};

export const HELP_CATEGORIES: readonly HelpCategory[] = [
	{
		id: "setup",
		icon: "⚙️",
		name: "Set up",
		about: "Add inter·punct, give it what it needs, and choose how it works on your server.",
		topics: [
			{ path: "/help/start" },
			{
				path: "/help/configuration",
				command: "settings",
				staff: "manage_server",
			},
			{ path: "/arg" },
			{
				path: "/help/diagnose",
				title: "Diagnose",
				command: "diagnose",
				staff: "manage_server",
			},
			{ path: "/about" },
		],
	},
	{
		id: "tickets",
		icon: "🎫",
		name: "Tickets",
		about: "Private channels where a member talks to your staff.",
		topics: [
			{ path: "/help/ticket", command: "ticket" },
			{
				path: "/help/ticket/setup",
				command: "ticket",
				staff: "manage_server",
			},
		],
	},
	{
		id: "messages",
		icon: "💬",
		name: "Messages and roles",
		about: "Welcome messages, buttons that give roles, ranks, and replies of your own.",
		topics: [
			{
				path: "/help/messages",
				command: "msgs setup",
				staff: "manage_server",
			},
			{ path: "/help/buttons", command: "panel", staff: "manage_server" },
			{
				path: "/help/quickrank",
				command: "quickrank",
				staff: "manage_server",
			},
			{
				path: "/help/customcommands",
				command: "command",
				staff: "manage_server",
			},
			{
				path: "/help/channels/pinbottom",
				title: "Kept at the bottom",
				panel: "pinbottom",
				command: "msgs pinbottom",
				staff: "manage_server",
			},
		],
	},
	{
		id: "moderation",
		icon: "🛡️",
		name: "Moderation",
		about: "Delete messages, slow a channel down, and keep unwanted members out.",
		topics: [
			{
				path: "/help/autodelete",
				command: "autodelete",
				staff: "manage_messages",
			},
			{ path: "/help/autoban", command: "autoban", staff: "ban_members" },
			{
				path: "/help/channels",
				command: "purge",
				staff: "manage_messages_here",
			},
			{ path: "/help/emoji", staff: "manage_emoji" },
		],
	},
	{
		id: "games",
		icon: "🎲",
		name: "Games and fun",
		about: "Games your members play with buttons, and small commands.",
		topics: [
			{ path: "/help/games", command: "play" },
			{ path: "/help/fun" },
			{ path: "/help/speedrun" },
		],
	},
];

/** The category a page is listed in, or its nearest parent page's ("/help/channels/purge"). */
export function categoryOf(path: string): HelpCategory | undefined {
	for (let p = path; p.length > 1; p = p.slice(0, p.lastIndexOf("/")) || "/")
		for (const c of HELP_CATEGORIES)
			if (c.topics.some((t) => t.path === p)) return c;
	return undefined;
}

/** A category's anchor on the website's help page: its heading's id. */
export function categoryAnchor(c: HelpCategory): string {
	// the website's help page gives each category's heading this id (helpHomePage)
	return c.name
		.toLowerCase()
		.replace(/[^a-z0-9 -]/g, "")
		.trim()
		.replace(/ +/g, "-");
}

/** The website's help page: the same categories and topics as /help in Discord. */
export const helpHomePage = docsPage({
	path: "/help",
	title: "Help",
	summary: "Every inter·punct command, by topic",
	short: [
		"{Title|inter·punct help}",
		"{Interpunct} helps you run a Discord server: tickets, autodelete rules, role buttons, welcome messages, and games for your members. Just added {Interpunct}? Start with {LinkDocs|/help/start}.",
		...HELP_CATEGORIES.flatMap((c) => [
			"",
			`{Heading|${c.name}|${categoryAnchor(c)}}`,
			c.about,
			...c.topics.map((t) => `{LinkSummary|${t.path}}`),
		]),
	].join("\n"),
});
