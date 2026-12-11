// Speedrun: one speedrun.com game per server (speedrun set), and its world record, a place
// on the leaderboard, a runner's best time, and a category's rules.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { messages } from "../../../../messages";
import { speedrunTimeFormat } from "../../../durationFormat";
import { ownGet } from "../../../safekeys";
import {
	arg,
	command,
	defer,
	escapeLikeOldRouter,
	fail,
	raw,
	reply,
	UserError,
	type Ctx,
	type Response,
} from "../../framework";
import * as api from "./api";
import { cardMessage, escape, type Card } from "./render";
import { clearDefault, getDefault, setDefault } from "./storage";

const MORE_INFO = "\n> More Info: <https://interpunct.info/speedrun>";

const docs = (path: string, usage: string, description: string) => ({
	path,
	usage,
	description,
	examples: [],
});
const categoryArg = () =>
	arg.optional(arg.words({ description: "A full-game category, like Any%" }));

/** Category names match without case, with or without a % at the end. */
function sameCategory(a: string, b: string): boolean {
	const norm = (s: string) => (s.endsWith("%") ? s : s + "%").toLowerCase();
	return norm(a) === norm(b);
}

const prefix = (ctx: Ctx) => ctx.guild!.settings.getPrefix(); // requires.guild

/** The server's game and the category asked for (its default category if none). */
async function gameAndCategory(
	ctx: Ctx,
	categoryName: string,
): Promise<{ gameID: string; category: api.Category }> {
	const set = await getDefault(ctx.guild!.id); // requires.guild
	if (!set)
		throw new UserError(
			raw(
				`Speedrun commands have not been set up on this server. Set them up with \`${await prefix(ctx)}speedrun set https://speedrun.com/game Category Name\`.` +
					MORE_INFO,
			),
		);
	if (!categoryName)
		return {
			gameID: set.gameID,
			category: await api.category(set.categoryID),
		};
	const categories = await api.gameCategories(set.gameID);
	const category = categories.find((c) => sameCategory(c.name, categoryName));
	if (!category)
		throw new UserError(
			raw(
				`The category ${escapeLikeOldRouter(categoryName)} is not on the selected game. Valid categories are: ${escapeLikeOldRouter(categories.map((c) => c.name).join(", "))}.` +
					MORE_INFO,
			),
		);
	return { gameID: set.gameID, category };
}

/** The bot can embed links in the channel (unknown: it tries). */
function canEmbed(ctx: Ctx): boolean {
	const perms = ctx.guilds.botPermissionsFor(ctx.channelId);
	return perms === undefined || (perms & P.EmbedLinks) === P.EmbedLinks;
}

const card = (ctx: Ctx, c: Card): Response =>
	reply(cardMessage(c, canEmbed(ctx)));

/** The run in a place, or a runner's run (by speedrun.com username). */
async function showRun(
	ctx: Ctx,
	which: number | string,
	categoryName: string,
): Promise<Response> {
	const start = ctx.now();
	const { gameID, category } = await gameAndCategory(ctx, categoryName);
	const board = await api.leaderboard(gameID, category.id);
	const player = (id: string) => board.players.data.find((p) => p.id === id);
	const found = board.runs.find((r) =>
		typeof which === "string"
			? player(
					r.run.players[0]?.id ?? "",
				)?.names.international.toLowerCase() === which.toLowerCase()
			: r.place === which,
	);
	if (!found)
		return typeof which === "string"
			? fail(
					raw(
						escapeLikeOldRouter(
							`No runs found for player ${which}.`,
						),
					),
				)
			: fail(
					raw(
						`No run found in ${messages.nd(which)} place.` +
							MORE_INFO,
					),
				);
	const run = found.run;
	const runner = player(run.players[0].id)!;
	const boardCategory = board.category.data;
	const trophy = ownGet(
		board.game.data.assets,
		"trophy-" + ["1st", "2nd", "3rd", "4th"][found.place - 1],
	);
	return card(ctx, {
		url: run.weblink,
		title: escape(speedrunTimeFormat(run.times.primary_t)),
		author: {
			name: runner.names.international,
			icon_url: runner.location
				? `https://www.speedrun.com/images/flags/${runner.location.country.code}.png`
				: undefined,
			url: runner.weblink,
		},
		description: `[${escape(boardCategory.name)}](${boardCategory.weblink})\n\t${escape(run.comment || "No comment")}\n\t`,
		footer: `Took ${ctx.now() - start} ms`,
		thumbnail: trophy?.uri,
	});
}

const wr = command({
	name: "wr",
	docs: docs(
		"/help/speedrun/wr",
		"wr {Optional|Category%}",
		"Get the current speedrun world record holder",
	),
	slash: false,
	args: { category: categoryArg() },
	requires: { guild: true },
	run: (ctx, { category = "" }) =>
		defer("public", () => showRun(ctx, 1, category)),
});

/** A whole number above 0, written as one ("2", not "2.0" or "+2"). */
function isPlace(n: number): boolean {
	const whole = Math.floor(n);
	return whole !== Infinity && String(whole) === String(n) && whole > 0;
}

const leaderboard = command({
	name: "leaderboard",
	docs: docs(
		"/help/speedrun/leaderboard",
		"leaderboard {Optional|Position#} {Optional|Category%}",
		"Show the speedrun leaderboard, optionally in a specific category / including a person in #th place",
	),
	slash: false,
	args: {
		place: arg.number({
			description: "The place on the leaderboard, like 2",
		}),
		category: categoryArg(),
	},
	requires: { guild: true },
	run: (ctx, { place, category = "" }) =>
		defer("public", async () => {
			if (!isPlace(place))
				return fail(
					raw(
						`A position is required, such as \`${await prefix(ctx)}speedrun leaderboard 26\`` +
							MORE_INFO,
					),
				);
			return await showRun(ctx, place, category);
		}),
});

const pb = command({
	name: "pb",
	docs: docs(
		"/help/speedrun/pb",
		"pb {Required|username} {Optional|Category%}",
		"Get the pb for a specific speedrun person",
	),
	slash: false,
	args: {
		username: arg.word({
			description: "The runner's speedrun.com username",
		}),
		category: categoryArg(),
	},
	requires: { guild: true },
	run: (ctx, { username, category = "" }) =>
		defer("public", () => showRun(ctx, username, category)),
});

const rules = command({
	name: "speedrun rules",
	docs: docs(
		"/help/speedrun/rules",
		"speedrun rules {Optional|Category%}",
		"Get the speedrun rules",
	),
	slash: false,
	args: { category: categoryArg() },
	requires: { guild: true },
	run: (ctx, { category: name = "" }) =>
		defer("public", async () => {
			const start = ctx.now();
			const { category } = await gameAndCategory(ctx, name);
			return card(ctx, {
				url: category.weblink,
				title: escape(category.name),
				description: escape(category.rules),
				footer: `Took ${ctx.now() - start} ms`,
			});
		}),
});

const disable = command({
	name: "speedrun disable",
	docs: docs(
		"/help/speedrun/disable",
		"speedrun disable",
		"disable speedrun commands",
	),
	slash: false,
	args: {},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx) {
		await clearDefault(ctx.guild!.id); // requires.guild
		return reply(raw("Speedrun commands disabled."), { tone: "success" });
	},
});

const set = command({
	name: "speedrun set",
	docs: docs(
		"/help/speedrun/set",
		"speedrun set {Required|https://speedrun.com/game%} {Required|Category%}",
		"Set the speedrun game",
	),
	slash: false,
	args: {
		page: arg.word({
			description: "The game's speedrun.com page, or its short name",
		}),
		category: categoryArg(),
	},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx, { page, category: categoryName = "" }) {
		const start = ctx.now();
		// the game's abbreviation is the end of its page's address
		const abbreviation = /[A-Za-z0-9_]+$/.exec(page)?.[0];
		if (!abbreviation || !categoryName)
			return fail(
				raw(
					"Usage: `speedrun set https://speedrun.com/mygame My Category`",
				),
			);
		return defer("public", async () => {
			const games = await api.gamesByAbbreviation(abbreviation);
			if (games.length < 1)
				return fail(
					raw(
						`No games found for the abbreviation \`${escape(abbreviation)}\`. Is the URL right?`,
					),
				);
			if (games.length > 1)
				return fail(
					raw(
						`Too many games were found for the abbreviation \`${escape(abbreviation)}\`. This should never happen, submit a bug report on the support server (\`about\`).`,
					),
				);
			const [game] = games;
			const categories = game.categories.data;
			const category = categories.find((c) =>
				sameCategory(c.name, categoryName),
			);
			if (!category)
				return fail(
					raw(
						`The category \`${escape(categoryName)}\` is not in the game.\n\tValid categories: ${escape(categories.map((c) => c.name).join(", "))}`,
					),
				);
			await setDefault(ctx.guild!.id, game.id, category.id); // requires.guild
			return reply(
				raw(
					escapeLikeOldRouter(
						`Default speedrun page updated to ${abbreviation}: ${categoryName} (ids: ${game.id}, ${category.id}). Took ${ctx.now() - start} ms.`,
					),
				),
				{ tone: "success" },
			);
		});
	},
});

export const speedrunCommands = [wr, leaderboard, pb, rules, disable, set];
