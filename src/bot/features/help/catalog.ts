// What help shows first: the topics, in categories. /help opens on these categories, each
// category lists its topics (a docs page each, with its title and summary), and the
// website's help page lists the same categories (helpHomePage below), so Discord and the
// website can't list different topics. The drift check (src/bot/site/drift.ts) checks every
// path, command and settings area here exists.

import {
	docsPage,
	joinPlain,
	localize,
	plainOf,
	type Catalog,
	type Localized,
	type Plain,
	type RunnerPerm,
} from "../../framework";
import { headingId } from "../../../lib/discord-markdown";

export type HelpTopic = {
	/** its docs page */
	path: string;
	/** what help calls it, when it's a command's page (titled with the command's name) */
	title?: Localized<Plain>;
	/** the id of the settings area it's about, when its page doesn't say (a command's page) */
	panel?: string;
	/** the slash commands it's used through, shown as clickable mentions ("ticket") */
	command?: string | readonly string[];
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
	name: Localized<Plain>;
	about: Localized<Plain>;
	topics: HelpTopic[];
};

export const HELP_CATEGORIES: readonly HelpCategory[] = [
	{
		id: "setup",
		icon: "⚙️",
		name: (t) => t.help.categories.setup.name,
		about: (t) => t.help.categories.setup.about,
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
				title: (t) => t.help.categories.diagnose,
				command: "diagnose",
				staff: "manage_server",
			},
			{ path: "/about" },
		],
	},
	{
		id: "tickets",
		icon: "🎫",
		name: (t) => t.help.categories.tickets.name,
		about: (t) => t.help.categories.tickets.about,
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
		name: (t) => t.help.categories.messages.name,
		about: (t) => t.help.categories.messages.about,
		topics: [
			{
				path: "/help/messages",
				command: "welcome",
				staff: "manage_server",
			},
			{
				path: "/help/buttons",
				command: "rolebuttons",
				staff: "manage_server",
			},
			{
				path: "/help/quickrank",
				command: "quickrank",
				staff: "manage_server",
			},
			{
				path: "/help/customcommands",
				command: "savedreplies",
				staff: "manage_server",
			},
			{
				path: "/help/channels/pinbottom",
				title: (t) => t.help.categories.pinbottom,
				panel: "pinbottom",
				command: "pinbottom",
				staff: "manage_server",
			},
		],
	},
	{
		id: "moderation",
		icon: "🛡️",
		name: (t) => t.help.categories.moderation.name,
		about: (t) => t.help.categories.moderation.about,
		topics: [
			{
				path: "/help/autodelete",
				command: "autodelete",
				staff: "manage_messages",
			},
			{ path: "/help/autoban", command: "autoban", staff: "ban_members" },
			{
				path: "/help/channels",
				command: ["purge", "slowmode", "send"],
				staff: "manage_messages_here",
			},
			{ path: "/help/emoji", staff: "manage_emoji" },
		],
	},
	{
		id: "games",
		icon: "🎲",
		name: (t) => t.help.categories.games.name,
		about: (t) => t.help.categories.games.about,
		topics: [
			{ path: "/help/games", command: "play" },
			{ path: "/help/fun" },
			{ path: "/help/speedrun", command: "speedrun wr" },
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

/** A category's anchor on the website's help page, in `t`'s locale: its heading's id. */
export function categoryAnchor(c: HelpCategory, t: Catalog): string {
	// the website gives each heading this id (helpHomePage writes the category's name as one)
	return headingId(plainOf(localize(c.name, t)));
}

/** The website's help page: the same categories and topics as /help in Discord. */
export const helpHomePage = docsPage({
	path: "/help",
	title: (t) => t.help.home.title,
	summary: (t) => t.help.home.summary,
	short: (t) =>
		t.help.home.short(
			joinPlain(
				HELP_CATEGORIES.map((c) =>
					t.help.home.category(
						localize(c.name, t),
						localize(c.about, t),
						joinPlain(
							c.topics.map((topic) =>
								t.help.home.topic(topic.path),
							),
							"\n",
						),
					),
				),
				"",
			),
		),
});
