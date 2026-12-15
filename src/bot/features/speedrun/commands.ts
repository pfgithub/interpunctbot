// Speedrun: one speedrun.com game per server (speedrun set), and its world record, a place
// on the leaderboard, a runner's best time, and a category's rules.

import { hasPermissions } from "../../../lib/permissions";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { speedrunTimeFormat } from "../../../lib/duration-format";
import { ownGet } from "../../../lib/safekeys";
import { ordinal } from "../../../lib/text";
import {
	arg,
	command,
	callOf,
	defer,
	escapeNoPings,
	fail,
	md,
	raw,
	reply,
	UserError,
	usageFail,
	type Command,
	type Ctx,
	type GuildCtx,
	type Response,
} from "../../framework";
import { escapeMarkdown } from "../../framework/markup";
import * as api from "./api";
import { cardMessage, type Card } from "./render";
import { clearDefault, loadDefault, saveDefault } from "./storage";

const MORE_INFO = "\n> More Info: <https://interpunct.info/speedrun>";

const categoryArg = (
	description = "A full-game category, like Any% (leave empty for the default category)",
) => arg.optional(arg.words({ description }));

/** Category names match without case, with or without a % at the end. */
function sameCategory(a: string, b: string): boolean {
	const norm = (s: string) => (s.endsWith("%") ? s : s + "%").toLowerCase();
	return norm(a) === norm(b);
}

/** The server's game and the category asked for (its default category if none). */
async function gameAndCategory(
	ctx: GuildCtx,
	categoryName: string,
): Promise<{ gameId: string; category: api.Category }> {
	const saved = await loadDefault(ctx.guild.id); // requires.guild
	if (!saved) {
		const setUp = await callOf(ctx, set, {
			page: "https://speedrun.com/game",
			category: "Category Name",
		});
		throw new UserError(
			md`Speedrun commands have not been set up on this server. Set them up with ${setUp}.${raw(MORE_INFO)}`,
		);
	}
	if (!categoryName)
		return {
			gameId: saved.gameId,
			category: await api.category(saved.categoryId),
		};
	const categories = await api.gameCategories(saved.gameId);
	const category = categories.find((c) => sameCategory(c.name, categoryName));
	if (!category)
		throw new UserError(
			raw(
				`The category ${escapeNoPings(categoryName)} is not on the selected game. Valid categories are: ${escapeNoPings(categories.map((c) => c.name).join(", "))}.` +
					MORE_INFO,
			),
		);
	return { gameId: saved.gameId, category };
}

/** The bot can embed links in the channel (unknown: it tries). */
function canEmbed(ctx: Ctx): boolean {
	const perms = ctx.guilds.botPermissionsFor(ctx.channelId);
	return hasPermissions(perms, P.EmbedLinks) !== false;
}

const card = (ctx: Ctx, c: Card): Response =>
	reply(cardMessage(c, canEmbed(ctx)));

/** Who ran a run, as its card shows them. */
type Runner = NonNullable<Card["author"]>;

/** The run's first runner: their speedrun.com account, or a guest's name. */
function runnerOf(
	board: api.Leaderboard,
	placed: api.Placed,
): Runner | undefined {
	const first = placed.run.players[0];
	if (!first) return undefined;
	if (first.rel === "guest") return { name: first.name };
	const user = board.players.data.find(
		(p) => p.rel === "user" && p.id === first.id,
	);
	if (user?.rel !== "user") return undefined;
	return {
		name: user.names.international,
		iconUrl: user.location
			? `https://www.speedrun.com/images/flags/${user.location.country.code}.png`
			: undefined,
		url: user.weblink,
	};
}

/** Which run to show: the one in a place, or a runner's (by speedrun.com username). */
type RunChoice = { place: number } | { runner: string };

async function showRun(
	ctx: GuildCtx,
	which: RunChoice,
	categoryName: string,
): Promise<Response> {
	const start = ctx.now();
	const { gameId, category } = await gameAndCategory(ctx, categoryName);
	const board = await api.leaderboard(gameId, category.id);
	const found = board.runs.find((r) =>
		"runner" in which
			? runnerOf(board, r)?.name.toLowerCase() ===
				which.runner.toLowerCase()
			: r.place === which.place,
	);
	if (!found)
		return "runner" in which
			? fail(
					raw(
						escapeNoPings(
							`No runs found for player ${which.runner}.`,
						),
					),
				)
			: fail(
					raw(
						`No run found in ${ordinal(which.place)} place.` +
							MORE_INFO,
					),
				);
	const run = found.run;
	const boardCategory = board.category.data;
	// the game's trophy pictures: trophy-1st to trophy-4th
	const trophy = ownGet(
		board.game.data.assets,
		`trophy-${ordinal(found.place)}`,
	);
	return card(ctx, {
		url: run.weblink,
		title: escapeMarkdown(speedrunTimeFormat(run.times.primary_t)),
		author: runnerOf(board, found),
		description: `[${escapeMarkdown(boardCategory.name)}](${boardCategory.weblink})\n\t${escapeMarkdown(run.comment || "No comment")}\n\t`,
		footer: `Took ${ctx.now() - start} ms`,
		thumbnail: trophy?.uri,
	});
}

const wr = command({
	name: "wr",
	docs: {
		path: "/help/speedrun/wr",
		description:
			"Show the world record in the server's speedrun game. Shows the run in first place: time, runner, category and the runner's comment, linked to speedrun.com. Without a category, uses the server's default category.",
		examples: [
			{
				in: "wr",
				out: "An embed: {Bold|27m:05.500s} by Fast, Any%, with the runner's comment",
			},
			{
				in: "wr chapter 1",
				out: "{Emoji|failure} The category chapter 1 is not on the selected game. Valid categories are: Any%, All Red Berries.",
			},
		],
	},
	slash: false,
	args: { category: categoryArg() },
	requires: { guild: true },
	run: (ctx, { category = "" }) =>
		defer("public", () => showRun(ctx, { place: 1 }, category)),
});

/** A whole number above 0, written as one ("2", not "2.0" or "+2"). */
function isPlace(n: number): boolean {
	const whole = Math.floor(n);
	return whole !== Infinity && String(whole) === String(n) && whole > 0;
}

const leaderboard: Command = command({
	name: "leaderboard",
	docs: {
		path: "/help/speedrun/leaderboard",
		description:
			"Show the run in a given place on the server's speedrun leaderboard. Shows one run: time, runner, category and comment. Without a category, uses the server's default category.",
		extendedDescription:
			'{Heading|Common problems}\n- "I need a number here" → Write the place as digits, without # or "nd": {Code|leaderboard 2}, not {Code|leaderboard #2}.',
		examples: [
			{
				in: "leaderboard 2",
				out: "An embed: {Bold|1h:02m:03.250s} by Slower, Any%",
			},
			{
				in: "leaderboard 5",
				out: "{Emoji|failure} No run found in 5th place.",
			},
		],
	},
	slash: false,
	args: {
		place: arg.number({
			description:
				"The place on the leaderboard, like 2 for second place",
		}),
		category: categoryArg(),
	},
	requires: { guild: true },
	run: (ctx, { place, category = "" }) =>
		defer("public", async () => {
			if (!isPlace(place)) {
				const example = await callOf(ctx, leaderboard, {
					place: "26",
				});
				return fail(
					md`A position is required, such as ${example}${raw(MORE_INFO)}`,
				);
			}
			return await showRun(ctx, { place }, category);
		}),
});

const pb = command({
	name: "pb",
	docs: {
		path: "/help/speedrun/pb",
		description:
			"Show a runner's best time in the server's speedrun game. Give the runner's speedrun.com username (not their Discord name); case doesn't matter. Without a category, uses the server's default category.",
		examples: [
			{ in: "pb fast", out: "An embed: the run by Fast" },
			{
				in: "pb nobody",
				out: "{Emoji|failure} No runs found for player nobody.",
			},
		],
	},
	slash: false,
	args: {
		username: arg.word({
			description: "The runner's speedrun.com username",
		}),
		category: categoryArg(),
	},
	requires: { guild: true },
	run: (ctx, { username, category = "" }) =>
		defer("public", () => showRun(ctx, { runner: username }, category)),
});

const rules = command({
	name: "speedrun rules",
	docs: {
		path: "/help/speedrun/rules",
		description:
			"Show a category's rules from speedrun.com. Without a category, shows the rules of the server's default category.",
		examples: [
			{
				in: "speedrun rules",
				out: "An embed: {Bold|Any%}, Timing starts on file select.",
			},
		],
	},
	slash: false,
	args: { category: categoryArg() },
	requires: { guild: true },
	run: (ctx, { category: name = "" }) =>
		defer("public", async () => {
			const start = ctx.now();
			const { category } = await gameAndCategory(ctx, name);
			return card(ctx, {
				url: category.weblink,
				title: escapeMarkdown(category.name),
				description: escapeMarkdown(category.rules),
				footer: `Took ${ctx.now() - start} ms`,
			});
		}),
});

const disable = command({
	name: "speedrun disable",
	docs: {
		path: "/help/speedrun/disable",
		description:
			"Turn off the speedrun commands and forget the game. Set a game again with {Command|speedrun set}.",
		examples: [
			{
				in: "speedrun disable",
				out: "{Emoji|success} Speedrun commands disabled.",
			},
		],
	},
	slash: false,
	args: {},
	requires: { guild: true, runner: ["manage_server"] },
	async run(ctx) {
		await clearDefault(ctx.guild.id); // requires.guild
		return reply(raw("Speedrun commands disabled."), { tone: "success" });
	},
});

const set: Command = command({
	name: "speedrun set",
	docs: {
		args: { page: "game link", category: { optional: false } },
		path: "/help/speedrun/set",
		description:
			"Choose the speedrun.com game and default category for the speedrun commands. Replaces the game set before. Category names don't depend on case and the % is optional.",
		extendedDescription:
			'{Heading|Common problems}\n- "Give the game\'s speedrun.com page, then a category." → Give the game\'s page address, then a category. Remove a / at the end of the address.\n- "No games found for the abbreviation …" → Remove anything after the game\'s name in the address (like ?…), or give only the short name from the address, like {Code|celeste}.',
		examples: [
			{
				in: "speedrun set https://www.speedrun.com/celeste any%",
				out: "{Emoji|success} Default speedrun page updated to celeste: any% (ids: game-celeste, cat-any). Took 250 ms.",
			},
		],
	},
	slash: false,
	args: {
		page: arg.word({
			description:
				"The game's speedrun.com page, like https://www.speedrun.com/celeste, or its short name",
		}),
		category: categoryArg("The category to show by default, like Any%"),
	},
	requires: { guild: true, runner: ["manage_server"] },
	async run(ctx, { page, category: categoryName = "" }) {
		const start = ctx.now();
		// the game's abbreviation is the end of its page's address
		const abbreviation = /[A-Za-z0-9_]+$/.exec(page)?.[0];
		if (!abbreviation || !categoryName)
			return await usageFail(
				ctx,
				set,
				"Give the game's speedrun.com page, then a category.",
			);
		return defer("public", async () => {
			const games = await api.gamesByAbbreviation(abbreviation);
			if (games.length < 1)
				return fail(
					raw(
						`No games found for the abbreviation \`${escapeMarkdown(abbreviation)}\`. Is the URL right?`,
					),
				);
			if (games.length > 1)
				return fail(
					raw(
						`Too many games were found for the abbreviation \`${escapeMarkdown(abbreviation)}\`. This should never happen, submit a bug report on the support server (\`about\`).`,
					),
				);
			const game = games[0]!; // exactly one, checked above
			const categories = game.categories.data;
			const category = categories.find((c) =>
				sameCategory(c.name, categoryName),
			);
			if (!category)
				return fail(
					raw(
						`The category \`${escapeMarkdown(categoryName)}\` is not in the game.\n\tValid categories: ${escapeMarkdown(categories.map((c) => c.name).join(", "))}`,
					),
				);
			await saveDefault(ctx.guild.id, game.id, category.id); // requires.guild
			return reply(
				raw(
					escapeNoPings(
						`Default speedrun page updated to ${abbreviation}: ${categoryName} (ids: ${game.id}, ${category.id}). Took ${ctx.now() - start} ms.`,
					),
				),
				{ tone: "success" },
			);
		});
	},
});

export const commands: Command[] = [wr, leaderboard, pb, rules, disable, set];
