export type Player = { id: string };
type Tile = string;

export type Move<State> = {
	button: Tile;
	player: Player;
	apply: (state: State) => State;
};
export type MoveSet<State> = Move<State>[];
export type GameConfig<State> = {
	setup: (player: Player[]) => State;
	getMoves: (state: State) => MoveSet<State>;
	render: (state: Readonly<State>) => string[];
	checkGameOver: (state: Readonly<State>) => boolean;
};

export const makeRules = <State>(
	conf: GameConfig<State>,
): GameConfig<State> => {
	return conf;
};

export type Tileset<T> = { tiles: T };
export function makeTileset<T>(tiles: T): Tileset<T> {
	return { tiles };
}

export type Board<TileData> = {
	w: number;
	h: number;
	tiles: TileData[][];
};
export function boardGet<T>(
	board: Board<T>,
	x: number,
	y: number,
): T | undefined {
	return board.tiles[y]?.[x];
}
export function boardSet<T>(
	board: Board<T>,
	x: number,
	y: number,
	tile: T,
): void {
	board.tiles[y]![x] = tile; // callers set a square of the board
}
export function boardMap<T>(
	board: Board<T>,
	tile: (tile: T, x: number, y: number) => T,
): Board<T> {
	return makeBoard(board.w, board.h, (x, y) =>
		tile(boardGet(board, x, y)!, x, y),
	);
}
export function boardRender<T>(
	board: Board<T>,
	draw: (tile: T, x: number, y: number) => string,
): string {
	return board.tiles
		.map((row, y) => row.map((tile, x) => draw(tile, x, y)).join(""))
		.join("\n");
}
export function boardMegarender<T>(
	board: Board<T>,
	_w: number,
	h: number,
	draw: (tile: T, x: number, y: number) => string[],
): string[][][] {
	const res: string[][][] = [];
	board.tiles.forEach((row, y) => {
		const rly: string[][] = new Array(h).fill(0).map(() => []);
		res.push(rly);
		row.forEach((tile, x) => {
			const drawn = draw(tile, x, y);
			drawn.forEach((line, i) => {
				const ty = i;
				rly[ty]!.push(line); // draw returns h lines
			});
		});
	});
	return res;
}
export function boardForEach<T>(
	board: Board<T>,
	cb: (tile: T, x: number, y: number) => void,
): void {
	for (let y = 0; y < board.h; y++) {
		for (let x = 0; x < board.w; x++) {
			cb(boardGet(board, x, y)!, x, y);
		}
	}
}
export function boardFilter<T>(
	board: Board<T>,
	filtration: (tile: T, x: number, y: number) => boolean,
): { tile: T; x: number; y: number }[] {
	const results: { tile: T; x: number; y: number }[] = [];
	boardForEach(board, (tile, x, y) => {
		if (filtration(tile, x, y)) results.push({ tile, x, y });
	});
	return results;
}
export function boardSearch<T>(
	board: Board<T>,
	startingPosition: Pos,
	cb: (tile: T, x: number, y: number) => Pos | "current" | "previous",
): { x: number; y: number; distance: number } | undefined {
	let [cx, cy] = startingPosition;
	let [x, y] = startingPosition;

	let i = 0;
	for (; i < 1000;) {
		const result =
			cx >= board.w || cx < 0 || cy >= board.h || cy < 0
				? "previous" // search will now automatically return prev when off board
				: cb(board.tiles[cy]![cx]!, cx, cy); // inside, checked above
		if (result === "previous")
			if (i === 0) return undefined;
			else return { x, y, distance: i };
		[x, y] = [cx, cy];
		i++;
		if (result === "current") return { x, y, distance: i };
		[cx, cy] = result;
	}
	throw new Error("Potentially infinite find!:(passed 1000)");
}

export type Pos = [number, number];

export function makeBoard<TileData>(
	w: number,
	h: number,
	fill: (x: number, y: number) => TileData,
): Board<TileData> {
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
	[x, y]: Pos,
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
	const lines: Pos[] = [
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
