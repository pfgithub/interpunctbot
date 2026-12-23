// Speedrun: one speedrun.com game per server (set up in /speedrun-setup, panel.ts), and
// /speedrun for everyone: its world record (wr), a place on the leaderboard or its top runs
// (leaderboard), and a runner's best time (pb). In text they're typed on their own too
// (`ip!wr`, `ip!leaderboard`, `ip!pb`), as before. A run's card has Leaderboard and Rules,
// and a world record's a menu of the game's other categories; they answer whoever uses
// them privately. The old speedrun set, speedrun disable and
// speedrun rules say where they went, and so does /wr.

import { ownGet } from "../../../lib/safekeys";
import {
	arg,
	button,
	callOf,
	command,
	defer,
	escapeNoPings,
	fail,
	inOnePlace,
	moved,
	movedSlash,
	reply,
	route,
	select,
	UserError,
	userMarkdown,
	type Button,
	type Catalog,
	type Choice,
	type Command,
	type Ctx,
	type GuildCtx,
	type MovedSlash,
	type Response,
	type Select,
	userPlain,
	MAX_SELECT_OPTIONS,
	MAX_SELECT_OPTION_TEXT,
} from "../../framework";
import * as api from "./api";
import { boardList, rulesCard, runCard, type Runner } from "./render";
import { loadDefault } from "./storage";
import { notACategory, sameCategory } from "./categories";
import { speedrunCommand } from "./panel";

/** How many runs the leaderboard lists. */
const TOP = 10;

/** The category suggestions: the server's game's full-game categories. */
async function suggestCategories(typed: string, ctx: Ctx): Promise<Choice[]> {
	if (!ctx.guild) return [];
	const saved = await loadDefault(ctx.guild.id);
	if (!saved) return [];
	const categories = await api.recentCategories(saved.gameId, ctx.now());
	return categories
		.filter((c) => c.name.toLowerCase().includes(typed.toLowerCase()))
		.slice(0, 25)
		.map((c) => ({
			name: userPlain(c.name.slice(0, 100)),
			value: c.name.slice(0, 100),
		}));
}

const categoryArg = () =>
	arg.optional(
		arg.words({
			description: (t) => t.speedrun.commands.categoryArg,
			autocomplete: suggestCategories,
		}),
	);

/** A name from speedrun.com in an error, escaped so it pings nobody. */
const noPings = (name: string) => userMarkdown(escapeNoPings(name));

/** The game's trophy pictures, by place (speedrun.com's asset names); a game may have none. */
const TROPHIES = ["trophy-1st", "trophy-2nd", "trophy-3rd", "trophy-4th"];

/** The server's game and the category asked for (its default category if none). */
async function gameAndCategory(
	ctx: GuildCtx,
	categoryName: string,
): Promise<{ gameId: string; category: api.Category }> {
	const saved = await loadDefault(ctx.guild.id); // requires.guild
	if (!saved)
		throw new UserError(
			ctx.t.speedrun.commands.noGame(await callOf(ctx, speedrunCommand)),
		);
	if (!categoryName)
		return {
			gameId: saved.gameId,
			category: await api.category(saved.categoryId),
		};
	const categories = await api.gameCategories(saved.gameId);
	const category = categories.find((c) => sameCategory(c.name, categoryName));
	if (!category)
		throw new UserError(notACategory(ctx.t, categoryName, categories));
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
function cardButtons(
	t: Catalog,
	gameId: string,
	categoryId: string,
): Button<never>[] {
	return [
		button({
			label: t.speedrun.cards.leaderboard,
			emoji: "🏆",
			style: "secondary",
			customId: speedrunButtons.id("b", gameId, categoryId),
		}),
		button({
			label: t.speedrun.cards.rulesButton,
			emoji: "📜",
			style: "secondary",
			customId: speedrunButtons.id("r", gameId, categoryId),
		}),
	];
}

/** A world record's menu: the game's other full-game categories, this one chosen. */
async function categoryMenu(
	ctx: Ctx,
	gameId: string,
	categoryId: string,
): Promise<Select<never> | undefined> {
	const categories = await api.recentCategories(gameId, ctx.now());
	if (categories.length < 2) return undefined;
	return select({
		placeholder: ctx.t.speedrun.cards.otherCategory,
		options: categories.slice(0, MAX_SELECT_OPTIONS).map((c) => ({
			label: userPlain(c.name.slice(0, MAX_SELECT_OPTION_TEXT)),
			value: c.id,
			default: c.id === categoryId,
		})),
		customId: speedrunButtons.id("w", gameId),
	});
}

/** Which run to show: the one in a place, or a runner's (by speedrun.com username). */
type RunChoice = { place: number } | { runner: string };

async function showRun(
	ctx: GuildCtx,
	which: RunChoice,
	categoryName: string,
): Promise<Response> {
	const { gameId, category } = await gameAndCategory(ctx, categoryName);
	return await runIn(ctx, gameId, category, which);
}

/** The run `which` in the category; a world record's card has the category menu. */
async function runIn(
	ctx: Ctx,
	gameId: string,
	category: api.Category,
	which: RunChoice,
	visibility: "public" | "private" = "public",
): Promise<Response> {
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
					ctx.t.speedrun.commands.noRun(
						noPings(which.runner),
						noPings(category.name),
					),
				)
			: fail(
					ctx.t.speedrun.commands.nobodyInPlace(
						ctx.t.framework.format.ordinal(which.place),
						noPings(category.name),
					),
				);
	const boardCategory = board.category.data;
	const trophyName = TROPHIES[found.place - 1];
	const trophy =
		trophyName === undefined
			? undefined
			: ownGet(board.game.data.assets ?? {}, trophyName);
	const menu =
		"place" in which && which.place === 1
			? await categoryMenu(ctx, gameId, boardCategory.id)
			: undefined;
	return reply(
		runCard(
			ctx.t,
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
			cardButtons(ctx.t, gameId, boardCategory.id),
			menu,
		),
		{ visibility },
	);
}

/** The category's top runs. */
async function topRuns(
	t: Catalog,
	gameId: string,
	category: api.Category,
): Promise<ReturnType<typeof boardList>> {
	const board = await api.leaderboard(gameId, category.id);
	return boardList(
		t,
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

/**
 * A run card's Leaderboard and Rules (`b` or `r`, the game, the category), and a world
 * record's category menu (`w`, the game, then the category chosen).
 */
export const speedrunButtons = route({
	prefix: "SPEEDRUN",
	requires: { guild: true },
	parse: ([what, game, category]) =>
		(what === "b" || what === "r" || what === "w") && game && category
			? { what, game, category }
			: undefined,
	handle: (ctx, { what, game, category }) =>
		defer("private", async () => {
			const c = await api.category(category);
			if (what === "w")
				return await runIn(ctx, game, c, { place: 1 }, "private");
			return reply(
				what === "b"
					? await topRuns(ctx.t, game, c)
					: rulesCard(ctx.t, {
							name: c.name,
							url: c.weblink,
							rules: c.rules,
						}),
				{ visibility: "private" },
			);
		}),
});

const wr: Command = command({
	name: "speedrun wr",
	text: { aliases: ["wr"] },
	docs: {
		path: "/help/speedrun/wr",
		description: (t) => t.speedrun.commands.wr.description,
		extendedDescription: (t) => t.speedrun.commands.wr.extendedDescription,
		examples: (t) => t.speedrun.commands.wr.examples,
	},
	args: { category: categoryArg() },
	requires: { guild: true },
	run: (ctx, { category = "" }) =>
		defer("public", () => showRun(ctx, { place: 1 }, category)),
});

/**
 * A place on the leaderboard: a whole number from 1. In text it may be written as "#2" or
 * "2nd" too; any other number is read so the command can say what a place is.
 */
const placeArg = () => {
	const n = arg.number({
		description: (t) => t.speedrun.commands.placeArg,
		integer: true,
		min: 1,
	});
	return arg.optionalFirst<number>({
		...n,
		fromText(text, scope) {
			const match =
				/^\s*#?(-?\d+(?:\.\d+)?)(?:st|nd|rd|th)?(?:\s+|$)([\S\s]*)$/i.exec(
					text,
				);
			return match
				? { value: +match[1]!, rest: match[2]! }
				: n.fromText(text, scope);
		},
	});
};

const leaderboard: Command = command({
	name: "speedrun leaderboard",
	text: { aliases: ["leaderboard"] },
	docs: {
		args: { place: { optional: true } },
		path: "/help/speedrun/leaderboard",
		description: (t) => t.speedrun.commands.leaderboard.description,
		extendedDescription: (t) =>
			t.speedrun.commands.leaderboard.extendedDescription,
		examples: (t) => t.speedrun.commands.leaderboard.examples,
	},
	args: {
		place: placeArg(),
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
				return reply(await topRuns(ctx.t, gameId, c));
			}
			// the text form reads any number: a place is a whole number above 0
			if (!Number.isInteger(place) || place < 1) {
				const example = await callOf(ctx, leaderboard, {
					place: "2",
				});
				return fail(ctx.t.speedrun.commands.notAPlace(example));
			}
			return await showRun(ctx, { place }, category);
		}),
});

const pb: Command = command({
	name: "speedrun pb",
	text: { aliases: ["pb"] },
	docs: {
		path: "/help/speedrun/pb",
		description: (t) => t.speedrun.commands.pb.description,
		extendedDescription: (t) => t.speedrun.commands.pb.extendedDescription,
		examples: (t) => t.speedrun.commands.pb.examples,
	},
	args: {
		runner: arg.word({
			description: (t) => t.speedrun.commands.runnerArg,
		}),
		category: categoryArg(),
	},
	requires: { guild: true },
	run: (ctx, { runner, category = "" }) =>
		defer("public", () => showRun(ctx, { runner }, category)),
});

const IN_THE_PANEL = inOnePlace(
	(t) => t.speedrun.commands.inThePanel,
	speedrunCommand,
	(t) => t.speedrun.commands.inThePanelAfter,
);

/** The old commands that the panel and the run card's buttons replaced. */
const movedCommands: Command[] = [
	moved("speedrun set", IN_THE_PANEL, "speedrun"),
	moved("speedrun disable", IN_THE_PANEL, "speedrun"),
	moved("speedrun rules", async (ctx) =>
		ctx.t.speedrun.commands.rulesMoved(await callOf(ctx, wr)),
	),
];

export const commands: Command[] = [wr, leaderboard, pb, ...movedCommands];

/** The old slash commands: /wr, and /speedrun when it was the settings panel. */
export const movedSlashCommands: MovedSlash[] = [
	movedSlash("wr", async (ctx) =>
		ctx.t.speedrun.commands.renamed(await callOf(ctx, wr)),
	),
	movedSlash(
		"speedrun",
		async (ctx) =>
			ctx.t.speedrun.commands.renamed(await callOf(ctx, speedrunCommand)),
		"speedrun",
	),
];
