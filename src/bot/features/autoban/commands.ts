// `ip!autoban add|list|clear` (text only): the words that get a member banned when they
// join with one in their name. The ban itself is src/events/autoban.ts.

import {
	arg,
	command,
	docsError,
	escapeLikeOldRouter,
	raw,
	reply,
	type Ctx,
} from "../../framework";
import { addAutobanWords, autobanWords, clearAutobanWords } from "./storage";

/** requires.guild */
const guildId = (ctx: Ctx) => ctx.guild!.id;

const HEADER =
	"Users with these words in their name (not case-sensitive) will be banned when they join the server:\n";

const add = command({
	name: "autoban add",
	slash: false,
	docs: {
		path: "/help/administration/autoban/add",
		usage: "autoban add {Required|words, one per line}",
		description:
			"Ban members who join with any of these words in their name.",
		extendedDescription:
			"Put each word on its own line after the command. The words are added to the list; upper and lower case don't matter, and a word matches anywhere in a name. Who can use it: Ban Members, and Manage Server or the bot manager role. {Interpunct} needs Ban Members, and its highest role must be above the member's roles.\n\n{Heading|Common problems}\n- \"Put the words on the lines after {Code|ip!autoban add}, one word per line.\": the words must start on a new line.",
		examples: [
			{
				in: "autoban add\ntwitch.tv\ndiscord.gg",
				out: "{Emoji|success} Users with these words in their name (not case-sensitive) will be banned when they join the server:\n(new) - twitch.tv\n(new) - discord.gg",
			},
		],
	},
	args: {
		words: arg.words({
			description:
				"The words to ban, one per line, starting on the line after the command",
		}),
	},
	requires: {
		guild: true,
		runner: ["ban_members", "manage_bot"],
		bot: ["ban_members"],
	},
	async run(ctx, { words }) {
		const added = words
			.split("\n")
			.map((w) => w.trim())
			.filter((w) => w);
		if (!added.length)
			return await docsError(ctx, "/errors/autoban/no-words");
		const all = await addAutobanWords(guildId(ctx), added);
		return reply(
			raw(
				HEADER +
					all
						.map(
							(w) =>
								(added.includes(w) ? "(new) " : "") +
								"- " +
								escapeLikeOldRouter(w),
						)
						.join("\n"),
			),
			{ tone: "success" },
		);
	},
});

const list = command({
	name: "autoban list",
	slash: false,
	docs: {
		path: "/help/administration/autoban/list",
		usage: "autoban list",
		description: "List the words that get members banned when they join.",
		extendedDescription:
			"Who can use it: Manage Server or the bot manager role (Ban Members isn't needed).",
		examples: [
			{
				in: "autoban list",
				out: "Users with these words in their name (not case-sensitive) will be banned when they join the server:\n- twitch.tv\n- discord.gg\n- free nitro",
			},
		],
	},
	args: {},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx) {
		const words = await autobanWords(guildId(ctx));
		return reply(
			raw(
				HEADER +
					(words.length
						? words
								.map((w) => "- " + escapeLikeOldRouter(w))
								.join("\n")
						: "*Autoban is not enabled on this server*"),
			),
		);
	},
});

const clear = command({
	name: "autoban clear",
	slash: false,
	docs: {
		path: "/help/administration/autoban/clear",
		usage: "autoban clear",
		description: "Remove every autoban word, which turns autoban off.",
		extendedDescription:
			"There's no way to remove one word: clear the list and add the others again. Who can use it: Manage Server (or the bot manager role) and Ban Members.",
		examples: [
			{
				in: "autoban clear",
				out: "{Emoji|success} Autoban is now disabled on this server",
			},
		],
	},
	args: {},
	requires: { guild: true, runner: ["manage_bot", "ban_members"] },
	async run(ctx) {
		await clearAutobanWords(guildId(ctx));
		return reply(raw("Autoban is now disabled on this server"), {
			tone: "success",
		});
	},
});

export const commands = [add, list, clear];
