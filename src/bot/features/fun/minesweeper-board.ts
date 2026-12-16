// A minesweeper board as spoiler tags: mines placed at random, each square showing how many
// mines touch it, and the squares around the top-left corner uncovered. Squares are
// separated by a zero-width space: Discord reads `||a||||b||` as one spoiler around
// `a||||b`, so without it the board doesn't lay out.

import { emoji } from "../../framework";

/** The ten tiles of a theme: 0 to 8 neighbouring mines, then a mine. */
type Tiles = readonly [
	string,
	string,
	string,
	string,
	string,
	string,
	string,
	string,
	string,
	string,
];

/** In the order the usage error lists them. */
export const THEMES = {
	numbers: [
		" ` ` ",
		" `1` ",
		" `2` ",
		" `3` ",
		" `4` ",
		" `5` ",
		" `6` ",
		" `7` ",
		" `8` ",
		" `X` ",
	],
	// read when used, as the emojis' ids are (src/bot/framework/app-emojis.ts)
	get customemojis(): Tiles {
		return [
			emoji("e_0"),
			emoji("e_1"),
			emoji("e_2"),
			emoji("e_3"),
			emoji("e_4"),
			emoji("e_5"),
			emoji("e_6"),
			emoji("e_7"),
			emoji("8_"),
			emoji("b_"),
		];
	},
	// the keycap emojis as characters: shorter than their :one: names, so bigger boards fit
	emojis: [
		"⬜",
		"1\uFE0F\u20E3",
		"2\uFE0F\u20E3",
		"3\uFE0F\u20E3",
		"4\uFE0F\u20E3",
		"5\uFE0F\u20E3",
		"6\uFE0F\u20E3",
		"7\uFE0F\u20E3",
		"8\uFE0F\u20E3",
		"💥",
	],
} as const satisfies { [name: string]: Tiles };
export type Theme = keyof typeof THEMES;

/** Between two squares: keeps Discord from reading `||a||||b||` as one spoiler. */
export const SQUARE_GAP = "\u200B";

/** A square's value from 9 up is a mine (9 plus its neighbouring mines). */
const MINE = 9;

export type BoardOptions = {
	width: number;
	height: number;
	/** the share of squares that are mines, 0 to 1 */
	mineShare: number;
	theme: Theme;
	/** a spoilered ; after every square, to mark mines with */
	flag: boolean;
	/** neighbouring empty squares open together, in one spoiler */
	group: boolean;
};

/** The board as message text, one line per row, and how many mines it has. */
export function createMinesweeperBoard(
	o: BoardOptions,
	random: () => number,
): { text: string; mines: number } {
	const { width: w, height: h } = o;
	// one random number per square, row by row
	const squares = Array.from({ length: h }, () =>
		Array.from({ length: w }, () => (random() > o.mineShare ? 0 : MINE)),
	);
	// no mine in the top-left corner (the squares of it the board has)
	for (let y = 0; y < Math.min(h, 2); y++)
		for (let x = 0; x < Math.min(w, 2); x++) squares[y]![x] = 0;
	const mines = countNeighbours(squares);
	const open = uncoverCorner(squares);
	const tiles = THEMES[o.theme];
	const text = squares
		.map((line, y) =>
			line
				.map((n, x) => {
					const hide = open[y]![x] ? "" : "||";
					// with group, an empty square opens together with its empty neighbours
					const joins = (nx: number) =>
						n === 0 && nx >= 0 && nx < w && line[nx] === 0;
					const before = o.group && joins(x - 1) ? "" : hide;
					const after = o.group && joins(x + 1) ? "" : hide;
					return (
						before +
						tiles[Math.min(n, MINE)] +
						after +
						(o.flag ? SQUARE_GAP + "||;||" : "")
					);
				})
				.join(SQUARE_GAP),
		)
		.join("\n");
	return { text, mines };
}

/** Adds to every square the mines around it (itself included); returns how many mines. */
function countNeighbours(squares: number[][]): number {
	const h = squares.length;
	const w = squares[0]?.length ?? 0;
	let mines = 0;
	// the indexes below are inside the board
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			if (squares[y]![x]! < MINE) continue;
			mines++;
			for (
				let ny = Math.max(y - 1, 0);
				ny <= Math.min(y + 1, h - 1);
				ny++
			)
				for (
					let nx = Math.max(x - 1, 0);
					nx <= Math.min(x + 1, w - 1);
					nx++
				)
					squares[ny]![nx]! += 1;
		}
	return mines;
}

/** The squares uncovered at the start: the top-left one, and every empty one it reaches. */
function uncoverCorner(squares: number[][]): boolean[][] {
	const h = squares.length;
	const w = squares[0]?.length ?? 0;
	const open = squares.map((line) => line.map(() => false));
	const next: [number, number][] = [[0, 0]];
	while (next.length) {
		let [y, x] = next.shift()!; // the loop runs while there is one
		y = Math.max(Math.min(y, h - 1), 0);
		x = Math.max(Math.min(x, w - 1), 0);
		if (open[y]![x]) continue;
		open[y]![x] = true;
		if (squares[y]![x] !== 0) continue;
		for (const [dy, dx] of AROUND) next.push([y + dy, x + dx]);
	}
	return open;
}

/** The eight neighbours, in the order the board was always uncovered in. */
const AROUND: readonly [number, number][] = [
	[1, -1],
	[1, 0],
	[1, 1],
	[0, -1],
	[0, 1],
	[-1, -1],
	[-1, 0],
	[-1, 1],
];
