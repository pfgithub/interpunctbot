// Speedrun: one speedrun.com game per server (set up in /speedrun, panel.ts), and its world
// record (/wr), a place on the leaderboard or its top runs (leaderboard), and a runner's
// best time (pb). A run's card has Leaderboard and Rules, which answer whoever presses them
// privately. The old speedrun set, speedrun disable and speedrun rules say where they went.

import { ownGet } from "../../../lib/safekeys";
import { ordinal } from "../../../lib/text";
import {
	arg,
	button,
	callOf,
	command,
	defer,
	escapeNoPings,
	fail,
	inOnePlace,
	markup,
	moved,
	raw,
	reply,
	route,
	UserError,
	type Button,
	type Choice,
	type Command,
	type Ctx,
	type GuildCtx,
	type Response,
} from "../../framework";
import * as api from "./api";
import { boardList, rulesCard, runCard, type Runner } from "./render";
import { loadDefault } from "./storage";
import { notACategory, sameCategory } from "./categories";
import { speedrunCommand } from "./panel";

/** How many runs the leaderboard lists. */
const TOP = 10;

/** /wr's category suggestions: the server's game's full-game categories. */
async function suggestCategories(typed: string, ctx: Ctx): Promise<Choice[]> {
	if (!ctx.guild) return [];
	const saved = await loadDefault(ctx.guild.id);
	if (!saved) return [];
	const categories = await api.recentCategories(saved.gameId, ctx.now());
	return categories
		.filter((c) => c.name.toLowerCase().includes(typed.toLowerCase()))
		.slice(0, 25)
		.map((c) => ({
			name: c.name.slice(0, 100),
			value: c.name.slice(0, 100),
		}));
}

const categoryArg = (
	description = "A full-game category, like Any% (leave empty for the default category)",
) => arg.optional(arg.words({ description, autocomplete: suggestCategories }));

/** The server's game and the category asked for (its default category if none). */
async function gameAndCategory(
	ctx: GuildCtx,
	categoryName: string,
): Promise<{ gameId: string; category: api.Category }> {
	const saved = await loadDefault(ctx.guild.id); // requires.guild
	if (!saved)
		throw new UserError(
			markup`This server has no speedrun.com game yet. Someone with Manage Server can choose one in ${await callOf(ctx, speedrunCommand)}.`,
		);
	if (!categoryName)
		return {
			gameId: saved.gameId,
			category: await api.category(saved.categoryId),
		};
	const categories = await api.gameCategories(saved.gameId);
	const category = categories.find((c) => sameCategory(c.name, categoryName));
	if (!category) throw new UserError(notACategory(categoryName, categories));
	return { gameId: saved.gameId, category };
}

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
		url: user.weblink,
		country: user.location?.country.code,
	};
}

/** A run card's buttons: the category's leaderboard and rules. */
function cardButtons(gameId: string, categoryId: string): Button<never>[] {
	return [
		button({
			label: "Leaderboard",
			emoji: "🏆",
			style: "secondary",
			customId: speedrunButtons.id("b", gameId, categoryId),
		}),
		button({
			label: "Rules",
			emoji: "📜",
			style: "secondary",
			customId: speedrunButtons.id("r", gameId, categoryId),
		}),
	];
}

/** Which run to show: the one in a place, or a runner's (by speedrun.com username). */
type RunChoice = { place: number } | { runner: string };

async function showRun(
	ctx: GuildCtx,
	which: RunChoice,
	categoryName: string,
): Promise<Response> {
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
							`${which.runner} has no run in ${category.name}. Give their speedrun.com username.`,
						),
					),
				)
			: fail(
					raw(
						escapeNoPings(
							`Nobody is in ${ordinal(which.place)} place in ${category.name}.`,
						),
					),
				);
	const boardCategory = board.category.data;
	// the game's trophy pictures: trophy-1st to trophy-4th; a game may have none
	const trophy = ownGet(
		board.game.data.assets ?? {},
		`trophy-${ordinal(found.place)}`,
	);
	return reply(
		runCard(
			{
				place: found.place,
				seconds: found.run.times.primary_t,
				url: found.run.weblink,
				runner: runnerOf(board, found),
				category: {
					name: boardCategory.name,
					url: boardCategory.weblink,
				},
				comment: found.run.comment,
				trophy: trophy?.uri,
			},
			cardButtons(gameId, boardCategory.id),
		),
	);
}

/** The category's top runs. */
async function topRuns(
	gameId: string,
	category: api.Category,
): Promise<ReturnType<typeof boardList>> {
	const board = await api.leaderboard(gameId, category.id);
	return boardList(
		{ name: category.name, url: category.weblink },
		board.runs.slice(0, TOP).map((r) => ({
			place: r.place,
			seconds: r.run.times.primary_t,
			url: r.run.weblink,
			runner: runnerOf(board, r),
		})),
		board.runs.length,
	);
}

/** A run card's Leaderboard and Rules: `b` or `r`, the game, the category. */
export const speedrunButtons = route({
	prefix: "SPEEDRUN",
	requires: { guild: true },
	parse: ([what, game, category]) =>
		(what === "b" || what === "r") && game && category
			? { what, game, category }
			: undefined,
	handle: (_ctx, { what, game, category }) =>
		defer("private", async () => {
			const c = await api.category(category);
			return reply(
				what === "b"
					? await topRuns(game, c)
					: rulesCard({
							name: c.name,
							url: c.weblink,
							rules: c.rules,
						}),
				{ visibility: "private" },
			);
		}),
});

const wr = command({
	name: "wr",
	docs: {
		path: "/help/speedrun/wr",
		description:
			"Show the world record in the server's speedrun.com game, with its leaderboard and rules.",
		extendedDescription:
			"Shows the run in first place: time, runner, category and the runner's comment, linked to speedrun.com. Without a category, it uses the server's default category; the slash form suggests the categories as you type. Press Leaderboard for the top runs, or Rules for the category's rules: they are shown only to you.",
		examples: ["wr", "wr chapter 1"],
	},
	args: { category: categoryArg() },
	requires: { guild: true },
	run: (ctx, { category = "" }) =>
		defer("public", () => showRun(ctx, { place: 1 }, category)),
});

const leaderboard: Command = command({
	name: "leaderboard",
	slash: false,
	docs: {
		args: { place: { optional: true } },
		path: "/help/speedrun/leaderboard",
		description:
			"Show the top runs on the server's speedrun leaderboard, or the run in one place.",
		extendedDescription:
			'Without a place, it lists the top 10 runs. With a place, it shows that run: time, runner, category and comment. Without a category, it uses the server\'s default category. {Command|wr} has the leaderboard too: press Leaderboard on its answer.\n\n{Heading|Common problems}\n- "I need a number here" → Write the place as digits, without # or "nd": {Code|leaderboard 2}, not {Code|leaderboard #2}.',
		examples: ["leaderboard", "leaderboard 2"],
	},
	args: {
		place: arg.optional(
			arg.number({
				description:
					"The place on the leaderboard, like 2 for second place (leave empty for the top 10)",
			}),
		),
		category: categoryArg(),
	},
	requires: { guild: true },
	run: (ctx, { place, category = "" }) =>
		defer("public", async () => {
			if (place === undefined) {
				const { gameId, category: c } = await gameAndCategory(
					ctx,
					category,
				);
				return reply(await topRuns(gameId, c));
			}
			// the text form reads any number: a place is a whole number above 0
			if (!Number.isInteger(place) || place < 1) {
				const example = await callOf(ctx, leaderboard, {
					place: "2",
				});
				return fail(
					markup`A place is a whole number from 1, like ${example}.`,
				);
			}
			return await showRun(ctx, { place }, category);
		}),
});

const pb = command({
	name: "pb",
	slash: false,
	docs: {
		path: "/help/speedrun/pb",
		description:
			"Show a runner's best time in the server's speedrun game, by their speedrun.com username.",
		extendedDescription:
			"Give the runner's speedrun.com username (not their Discord name); case doesn't matter. Without a category, it uses the server's default category.",
		examples: ["pb fast", "pb nobody"],
	},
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

const IN_THE_PANEL = inOnePlace(
	"The speedrun.com game is chosen",
	speedrunCommand,
	", with **Choose a game**, the Default category menu and **Turn off**.",
);

/** The old commands that the panel and /wr's buttons replaced. */
const movedCommands: Command[] = [
	moved("speedrun set", IN_THE_PANEL),
	moved("speedrun disable", IN_THE_PANEL),
	moved(
		"speedrun rules",
		async (ctx) =>
			markup`A category's rules are under ${await callOf(ctx, wr)}: press **Rules** on its answer.`,
	),
];

export const commands: Command[] = [wr, leaderboard, pb, ...movedCommands];
