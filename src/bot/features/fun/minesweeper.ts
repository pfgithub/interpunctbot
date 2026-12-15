// minesweeper: a board of spoiler tags, the top-left corner uncovered. Options in any
// order: a difficulty, a mine percentage, a size (at most 25x25), a theme, flag, group.

import { keysOf } from "../../../lib/safekeys";
import {
	arg,
	command,
	noAnswer,
	raw,
	usageFail,
	type Command,
} from "../../framework";
import {
	createMinesweeperBoard,
	THEMES,
	type BoardOptions,
	type Theme,
} from "./minesweeper-board";
import { fun } from "./requires";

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
	if (unknown.join(" ").trim()) return { unknown: unknown.join(" ").trim() };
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

export const minesweeper: Command = command({
	name: "minesweeper",
	slash: false,
	docs: {
		args: { options: { optional: true } },
		path: "/help/fun/minesweeper",
		description: "Post a minesweeper board made of spoiler tags.",
		extendedDescription: `Open spoilers to uncover squares; the top-left corner is uncovered for you. By default the board is 13×15, medium, with emoji. Add any of:
- a difficulty: easy, medium, hard, veryhard, epic or ultra
- a mine percentage, like 20%
- a size, like 10x10 (at most 25x25)
- a theme: emojis, numbers or customemojis
- flag or group

Big boards can be too long for one message and fail.`,
		examples: [
			{
				in: "minesweeper 3x3 0%",
				out: `{Blockquote|⬜⬜⬜
⬜⬜⬜
⬜⬜⬜}
{Bold|3}x{Bold|3} \\| theme: {Bold|emojis} \\| difficulty: {Bold|custom} (0%) \\| 0 mines`,
			},
		],
	},
	args: {
		options: arg.words({
			description:
				"Any of: a difficulty, a mine percentage like 20%, a size like 10x10, a theme, flag, group",
		}),
	},
	requires: fun,
	async run(ctx, { options }) {
		const o = parseOptions(options);
		if ("unknown" in o)
			return await usageFail(
				ctx,
				minesweeper,
				`I don't know the option ${o.unknown}. Options: a difficulty (${DIFFICULTY_NAMES.join(", ")}), a mine percentage like 20%, a size like 10x10, a theme (${THEME_NAMES.join(", ")}), flag, group.`,
			);
		const board = createMinesweeperBoard(o, () => ctx.random());
		const summary =
			`**${o.width}**x**${o.height}** | theme: **${o.theme}** | difficulty: **${o.difficulty}** (${Math.round(o.mineShare * 100)}%) | ${board.mines} mines ` +
			(o.flag ? "flag " : "") +
			(o.group ? "group" : "");
		const lines = [...board.text.split("\n").map((l) => `> ${l}`), summary];
		// a big board is longer than a message can be, and fails
		await ctx.discord.send(ctx.channelId, { text: raw(lines.join("\n")) });
		return noAnswer;
	},
});
