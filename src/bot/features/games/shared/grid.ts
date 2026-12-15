// A grid of tiles, w wide and h high, and what the board games do with one: look tiles up,
// change them, draw them as text, search them, and find lines of the same tile.

export type Grid<TileData> = {
	w: number;
	h: number;
	tiles: TileData[][];
};
export function tileAt<T>(board: Grid<T>, x: number, y: number): T | undefined {
	return board.tiles[y]?.[x];
}
export function setTile<T>(
	board: Grid<T>,
	x: number,
	y: number,
	tile: T,
): void {
	board.tiles[y]![x] = tile; // callers set a square of the board
}
export function drawGrid<T>(
	board: Grid<T>,
	draw: (tile: T, x: number, y: number) => string,
): string {
	return board.tiles
		.map((row, y) => row.map((tile, x) => draw(tile, x, y)).join(""))
		.join("\n");
}
/** Each tile drawn as `h` lines; per row of the board, its lines of drawn tiles. */
export function drawGridBlocks<T>(
	board: Grid<T>,
	h: number,
	draw: (tile: T, x: number, y: number) => string[],
): string[][][] {
	return board.tiles.map((row, y) => {
		const lines: string[][] = Array.from({ length: h }, () => []);
		row.forEach((tile, x) => {
			draw(tile, x, y).forEach((line, i) => {
				lines[i]!.push(line); // draw returns h lines
			});
		});
		return lines;
	});
}
export function forEachTile<T>(
	board: Grid<T>,
	cb: (tile: T, x: number, y: number) => void,
): void {
	for (let y = 0; y < board.h; y++) {
		for (let x = 0; x < board.w; x++) {
			cb(tileAt(board, x, y)!, x, y);
		}
	}
}
export function findTiles<T>(
	board: Grid<T>,
	matches: (tile: T, x: number, y: number) => boolean,
): { tile: T; x: number; y: number }[] {
	const results: { tile: T; x: number; y: number }[] = [];
	forEachTile(board, (tile, x, y) => {
		if (matches(tile, x, y)) results.push({ tile, x, y });
	});
	return results;
}
export type Position = [number, number];

export function createGrid<TileData>(
	w: number,
	h: number,
	fill: (x: number, y: number) => TileData,
): Grid<TileData> {
	const tiles: TileData[][] = [];
	for (let y = 0; y < h; y++) {
		tiles[y] = [];
		for (let x = 0; x < w; x++) {
			tiles[y]![x] = fill(x, y); // the row was just made
		}
	}
	return { tiles, w, h };
}

/**
 * Whether the tile at (x, y) is in a line of `n` or more tiles that `same` accepts: across,
 * down or diagonally. `at` gives a tile, undefined off the board.
 */
export function inARow<T>(
	at: (x: number, y: number) => T | undefined,
	[x, y]: Position,
	n: number,
	same: (tile: T) => boolean,
): boolean {
	const run = (dx: number, dy: number) => {
		let count = 0;
		for (;;) {
			const tile = at(x + dx * (count + 1), y + dy * (count + 1));
			if (tile === undefined || !same(tile)) return count;
			count++;
		}
	};
	const lines: Position[] = [
		[1, 0],
		[0, 1],
		[1, 1],
		[1, -1],
	];
	return lines.some(([dx, dy]) => 1 + run(dx, dy) + run(-dx, -dy) >= n);
}

/** `map` of each whole number from `from` to `to`, both included. */
export function range<T>(from: number, to: number, map: (v: number) => T): T[] {
	const out: T[] = [];
	for (let i = from; i <= to; i++) out.push(map(i));
	return out;
}
