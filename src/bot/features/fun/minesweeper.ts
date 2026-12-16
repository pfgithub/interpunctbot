// minesweeper and /minesweeper: a board of spoiler tags in a box, the top-left corner
// uncovered. Options in any order: a difficulty, a mine percentage, a size (at most 25x25),
// a theme, flag, group. The slash form suggests them as you type, so a phone needs no
// typing. A board too long for one message is refused with a size that fits.

import { keysOf } from "../../../lib/safekeys";
import {
	arg,
	command,
	container,
	fail,
	layout,
	noAnswer,
	raw,
	reply,
	textBlock,
	usageFail,
	type Choice,
	type Command,
	funOn,
	MAX_AUTOCOMPLETE_CHOICES,
	MAX_LAYOUT_TEXT,
} from "../../framework";
import {
	createMinesweeperBoard,
	THEMES,
	type BoardOptions,
	type Theme,
} from "./minesweeper-board";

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
/** What the difficulties are called in the board's heading. */
const DIFFICULTY_TEXT: { readonly [d in Difficulty]: string } = {
	easy: "easy",
	medium: "medium",
	hard: "hard",
	veryhard: "very hard",
	epic: "epic",
	ultra: "ultra",
};
/** The sizes the slash form suggests. */
const SUGGESTED_SIZES = ["6x6", "8x8", "10x10", "13x15", "16x16"];
/** The largest board side. */
const MAX_SIDE = 25;
/** The board without a size (or with a side of 0): 13 wide, 15 high, medium. */
const DEFAULT_WIDTH = 13;
const DEFAULT_HEIGHT = 15;
const DEFAULT_DIFFICULTY: Difficulty = "medium";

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

/** The words the slash option suggests, by kind: a board takes one of each. */
const SUGGESTIONS: readonly (readonly string[])[] = [
	DIFFICULTY_NAMES,
	SUGGESTED_SIZES,
	THEME_NAMES,
	["flag"],
	["group"],
];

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
		.map((value) => ({ name: value, value }));
}

export const minesweeper: Command = command({
	name: "minesweeper",
	docs: {
		args: { options: { optional: true } },
		path: "/help/fun/minesweeper",
		description:
			"Post a minesweeper board made of spoilers, to open one square at a time.",
		extendedDescription: `Tap a square to open it; the top-left corner is open for you. By default the board is 13×15, medium, with emoji. Add any of, in any order:
- a difficulty: easy, medium, hard, veryhard, epic or ultra
- a mine percentage, like 20%
- a size, like 10x10 (at most 25x25)
- a theme: emojis, numbers or customemojis
- flag: a spoiler after each square, to mark mines
- group: empty squares next to each other open together

In the slash form, the options are suggested as you type them.

{Heading|Common problems}
- "That board doesn't fit in one message" → Pick the size it suggests, or a smaller one.`,
		examples: ["minesweeper 3x3 0%"],
	},
	args: {
		options: arg.optional(
			arg.words({
				description:
					"Any of: a difficulty, a mine percentage like 20%, a size like 10x10, a theme, flag, group",
				autocomplete: suggest,
			}),
		),
	},
	requires: funOn,
	async run(ctx, { options = "" }) {
		const o = parseOptions(options.trim());
		if ("unknown" in o)
			return await usageFail(
				ctx,
				minesweeper,
				`I don't know the option ${o.unknown}. Options: a difficulty (${DIFFICULTY_NAMES.join(", ")}), a mine percentage like 20%, a size like 10x10, a theme (${THEME_NAMES.join(", ")}), flag, group.`,
			);
		const board = createMinesweeperBoard(o, () => ctx.random());
		const percent = Math.round(o.mineShare * 100);
		const kind =
			o.difficulty === "custom"
				? `${percent}% mines`
				: `${DIFFICULTY_TEXT[o.difficulty]} (${percent}% mines)`;
		const extras = [
			...(o.theme === "emojis" ? [] : [`${o.theme} theme`]),
			...(o.flag ? ["flag"] : []),
			...(o.group ? ["group"] : []),
		];
		const heading = `## 💣 Minesweeper\n-# ${o.width}×${o.height} · ${kind} · ${board.mines} ${board.mines === 1 ? "mine" : "mines"}${extras.map((e) => " · " + e).join("")}`;
		const length = heading.length + board.text.length;
		if (length > MAX_LAYOUT_TEXT) {
			// the squares that fit, as a square board
			const squares =
				(o.width * o.height * MAX_LAYOUT_TEXT * 0.95) / length;
			const side = Math.max(Math.floor(Math.sqrt(squares)), 1);
			return fail(
				`That board doesn't fit in one message. Try ${side}x${side} or smaller.`,
			);
		}
		const view = layout([
			textBlock(raw(heading)),
			container({}, [textBlock(raw(board.text))]),
		]);
		if (ctx.surface !== "text") return reply(view);
		// a text command's board is posted on its own, without the reply's mention
		await ctx.discord.send(ctx.channelId, view);
		return noAnswer;
	},
});
