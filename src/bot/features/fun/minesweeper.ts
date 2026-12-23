// minesweeper and /minesweeper: a board of spoiler tags in a box, the top-left corner
// uncovered, with New board under it. Options in any order: a difficulty, a mine percentage,
// a size (at most 25x25), a theme, flag, group. The slash form has the difficulty and the
// theme as choices and suggests the rest as you type, so a phone needs no typing. A board
// too long for one message is refused with a size that fits.

import { keysOf } from "../../../lib/safekeys";
import {
	arg,
	button,
	command,
	container,
	fail,
	layout,
	noAnswer,
	reply,
	route,
	row,
	textBlock,
	type Catalog,
	type Ctx,
	type Plain,
	type Response,
	type View,
	userMarkdown,
	usageFail,
	type Choice,
	type Command,
	funOn,
	MAX_AUTOCOMPLETE_CHOICES,
	MAX_LAYOUT_TEXT,
	userPlain,
} from "../../framework";
import {
	createMinesweeperBoard,
	THEMES,
	type BoardOptions,
	type Theme,
} from "./minesweeper-board";
import { markdownOf } from "../../framework";

/** The difficulties: the share of squares that are mines. */
const DIFFICULTIES = {
	easy: 0.05,
	medium: 0.15,
	hard: 0.2,
	veryhard: 0.25,
	epic: 0.3,
	ultra: 0.45,
} as const;
type Difficulty = keyof typeof DIFFICULTIES;
const DIFFICULTY_NAMES = keysOf(DIFFICULTIES);
const THEME_NAMES = keysOf(THEMES);
/** The sizes the slash form suggests. */
const SUGGESTED_SIZES = ["6x6", "8x8", "10x10", "13x15", "16x16"];
/** The largest board side. */
const MAX_SIDE = 25;
/** The board without a size (or with a side of 0): 13 wide, 15 high, medium. */
const DEFAULT_WIDTH = 13;
const DEFAULT_HEIGHT = 15;
const DEFAULT_DIFFICULTY: Difficulty = "medium";

/** The difficulties as the slash command's choices: their names in the heading. */
const DIFFICULTY_CHOICES: {
	readonly [d in Difficulty]: (t: Catalog) => Plain;
} = {
	easy: (t) => t.fun.minesweeper.difficulties.easy,
	medium: (t) => t.fun.minesweeper.difficulties.medium,
	hard: (t) => t.fun.minesweeper.difficulties.hard,
	veryhard: (t) => t.fun.minesweeper.difficulties.veryhard,
	epic: (t) => t.fun.minesweeper.difficulties.epic,
	ultra: (t) => t.fun.minesweeper.difficulties.ultra,
};
/** The themes as the slash command's choices. */
const THEME_CHOICES: { readonly [th in Theme]: (t: Catalog) => Plain } = {
	emojis: (t) => t.fun.minesweeper.themes.emojis,
	numbers: (t) => t.fun.minesweeper.themes.numbers,
	customemojis: (t) => t.fun.minesweeper.themes.customemojis,
};

/** The board's options, and the difficulty shown: a name, or "custom" for a percentage. */
type Options = BoardOptions & { difficulty: Difficulty | "custom" };

/** The options in `words` (any order; a later one wins), or the words it doesn't know. */
function parseOptions(words: string): Options | { unknown: string } {
	let difficulty: Difficulty | undefined;
	let percent: number | undefined;
	let theme: Theme = "emojis";
	let width = 0;
	let height = 0;
	let flag = false;
	let group = false;
	const unknown: string[] = [];
	for (const word of words.split(" ")) {
		const named = DIFFICULTY_NAMES.find((d) => d === word);
		const themed = THEME_NAMES.find((t) => t === word);
		const size = /^([0-9]+)x([0-9]+)$/.exec(word);
		const share = /^([0-9]+)%$/.exec(word);
		if (named) [difficulty, percent] = [named, undefined];
		else if (themed) theme = themed;
		else if (word === "flag") flag = true;
		else if (word === "group") group = true;
		else if (size) {
			// the pattern has two groups
			width = Math.min(Number(size[1]!), MAX_SIDE);
			height = Math.min(Number(size[2]!), MAX_SIDE);
		} else if (share)
			// the pattern has one group
			[difficulty, percent] = [
				undefined,
				Math.min(Math.max(Number(share[1]!), 0), 100),
			];
		else unknown.push(word);
	}
	const unknownText = unknown.join(" ").trim();
	if (unknownText) return { unknown: unknownText };
	const mines =
		difficulty === undefined && percent !== undefined
			? { difficulty: "custom" as const, mineShare: percent / 100 }
			: {
					difficulty: difficulty ?? DEFAULT_DIFFICULTY,
					mineShare: DIFFICULTIES[difficulty ?? DEFAULT_DIFFICULTY],
				};
	return {
		...mines,
		theme,
		width: width || DEFAULT_WIDTH,
		height: height || DEFAULT_HEIGHT,
		flag,
		group,
	};
}

/**
 * The words the slash option suggests, by kind: a board takes one of each. The difficulty
 * and the theme are choices of their own.
 */
const SUGGESTIONS: readonly (readonly string[])[] = [
	SUGGESTED_SIZES,
	["flag"],
	["group"],
];

/** The options as words parseOptions reads back the same: what New board carries. */
function optionWords(o: Options): string {
	return [
		o.difficulty === "custom"
			? `${Math.round(o.mineShare * 100)}%`
			: o.difficulty,
		`${o.width}x${o.height}`,
		o.theme,
		...(o.flag ? ["flag"] : []),
		...(o.group ? ["group"] : []),
	].join(" ");
}

/** A board for `o`, with its heading and New board, or why it can't be one. */
function boardView(ctx: Ctx, o: Options): View | { tooBig: number } {
	const t = ctx.t.fun.minesweeper;
	const board = createMinesweeperBoard(o, () => ctx.random());
	const percent = Math.round(o.mineShare * 100);
	const kind =
		o.difficulty === "custom"
			? t.custom(percent)
			: t.named(t.difficulties[o.difficulty], percent);
	// flag and group are the options' names, as typed
	const extras = [
		...(o.theme === "emojis" ? [] : [t.theme(o.theme)]),
		...(o.flag ? ["flag"] : []),
		...(o.group ? ["group"] : []),
	];
	const heading = t.heading(o.width, o.height, kind, board.mines, extras);
	const length = markdownOf(heading).length + board.text.length;
	if (length > MAX_LAYOUT_TEXT) {
		// the squares that fit, as a square board
		const squares = (o.width * o.height * MAX_LAYOUT_TEXT * 0.95) / length;
		return { tooBig: Math.max(Math.floor(Math.sqrt(squares)), 1) };
	}
	return layout([
		container({}, [
			textBlock(heading),
			// the board: spoilers around emojis or digits, no words
			textBlock(userMarkdown(board.text)),
			row(
				button({
					label: t.newBoard,
					emoji: "💣",
					style: "secondary",
					customId: newBoard.id(optionWords(o)),
				}),
			),
		]),
	]);
}

/** New board, under a board: `<the options as words>`; another board like it, below. */
export const newBoard = route({
	prefix: "MINESNEW",
	requires: funOn,
	parse: ([words]) => {
		const o = words === undefined ? undefined : parseOptions(words);
		return o && !("unknown" in o) ? o : undefined;
	},
	handle(ctx, o): Response {
		const view = boardView(ctx, o);
		if ("tooBig" in view)
			return fail(ctx.t.fun.minesweeper.tooBig(view.tooBig));
		return reply(view);
	},
});

/**
 * Suggestions while the slash option is typed: what's typed so far, then each option that
 * could come next (one of each kind), the last word completed if it's half typed.
 */
function suggest(typed: string): Choice[] {
	const words = typed.trim() ? typed.trim().split(/\s+/) : [];
	const halfTyped = typed && !/\s$/.test(typed) ? (words.pop() ?? "") : "";
	const given = new Set(words);
	const next = SUGGESTIONS.filter(
		(kind) => !kind.some((w) => given.has(w)),
	).flatMap((kind) =>
		kind.filter((w) => w.startsWith(halfTyped.toLowerCase())),
	);
	const asTyped =
		typed.trim() && "unknown" in parseOptions(typed.trim())
			? []
			: [typed.trim()];
	return [
		...new Set([
			...asTyped.filter((t) => t),
			...next.map((w) => [...words, w].join(" ")),
		]),
	]
		.slice(0, MAX_AUTOCOMPLETE_CHOICES)
		.map((value) => ({ name: userPlain(value), value }));
}

export const minesweeper: Command = command({
	name: "minesweeper",
	docs: {
		args: { options: { optional: true } },
		path: "/help/fun/minesweeper",
		description: (t) => t.fun.minesweeper.description,
		extendedDescription: (t) => t.fun.minesweeper.extendedDescription,
		examples: (t) => t.fun.minesweeper.examples,
	},
	args: {
		// in text, typed first or anywhere among the options
		difficulty: arg.optionalFirst(
			arg.oneOf({
				description: (t) => t.fun.minesweeper.difficulty,
				values: DIFFICULTY_CHOICES,
			}),
		),
		theme: arg.optionalFirst(
			arg.oneOf({
				description: (t) => t.fun.minesweeper.themeOption,
				values: THEME_CHOICES,
			}),
		),
		options: arg.optional(
			arg.words({
				description: (t) => t.fun.minesweeper.options,
				autocomplete: suggest,
			}),
		),
	},
	requires: funOn,
	async run(ctx, { difficulty, theme, options = "" }) {
		const t = ctx.t.fun.minesweeper;
		// the options' words win over the choices, as a later word wins in text
		const words = [difficulty, theme, options.trim()]
			.filter((w) => w)
			.join(" ");
		const o = parseOptions(words);
		if ("unknown" in o)
			return await usageFail(
				ctx,
				minesweeper,
				t.unknownOption(o.unknown, DIFFICULTY_NAMES, THEME_NAMES),
			);
		const view = boardView(ctx, o);
		if ("tooBig" in view) return fail(t.tooBig(view.tooBig));
		if (ctx.surface !== "text") return reply(view);
		// a text command's board is posted on its own, without the reply's mention
		await ctx.discord.send(ctx.channelId, view);
		return noAnswer;
	},
});
