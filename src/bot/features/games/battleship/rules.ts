// Battleship's rules, without Discord: the ships, placing them, firing at a grid.

import { forEachTile, tileAt, createGrid, type Grid } from "../shared/grid";

/** `ship`: 0 for water, else which ship (SHIPS[ship]) */
export type Tile = { ship: number; attacked: boolean };
export type ShipGrid = Grid<Tile>;

export const SIZE = 10;
export const SHIPS: { length: number; color: string; name: string }[] = [
	{ length: 0, color: "NO", name: "NONE" },
	{ length: 5, color: "🟫", name: "Carrier" },
	{ length: 4, color: "🟩", name: "Battleship" },
	{ length: 3, color: "🟧", name: "Cruiser" },
	{ length: 3, color: "🟪", name: "Submarine" },
	{ length: 2, color: "🟥", name: "Destroyer" },
];
/** the ships a player places: 1 to 5 */
export const FLEET = [1, 2, 3, 4, 5];

/** The ways a ship can point from its first square, with their buttons' labels. */
export const DIRECTIONS = [
	[-1, 0, "←"],
	[0, 1, "↓"],
	[0, -1, "↑"],
	[1, 0, "→"],
] as const;

export const emptyGrid = (): ShipGrid =>
	createGrid(SIZE, SIZE, () => ({ ship: 0, attacked: false }));

/** "B4": the square's letter and number */
export const square = (x: number, y: number) =>
	String.fromCharCode(0x41 + x) + (y + 1);

/**
 * Whether ship `ship` fits from (x, y) in direction (dx, dy), apart from where it is now.
 * The direction and the ship come from a press's custom_id, so anything but one step
 * across or down and a ship of the fleet doesn't fit.
 */
export function fits(
	grid: ShipGrid,
	x: number,
	y: number,
	[dx, dy]: readonly [number, number],
	ship: number,
): boolean {
	if (Math.abs(dx) + Math.abs(dy) !== 1 || !Number.isInteger(dx + dy))
		return false;
	if (!FLEET.includes(ship)) return false;
	// ship is one of FLEET, 1 to 5
	for (let i = 0; i < SHIPS[ship]!.length; i++) {
		const tile = tileAt(grid, x + dx * i, y + dy * i);
		if (!tile || (tile.ship && tile.ship !== ship)) return false;
	}
	return true;
}

/** Moves ship `ship` to start at (x, y) in direction (dx, dy); false if it doesn't fit. */
export function place(
	grid: ShipGrid,
	x: number,
	y: number,
	direction: readonly [number, number],
	ship: number,
): boolean {
	if (!fits(grid, x, y, direction, ship)) return false;
	forEachTile(grid, (tile) => {
		if (tile.ship === ship) tile.ship = 0;
	});
	// fits checked that ship is one of FLEET
	for (let i = 0; i < SHIPS[ship]!.length; i++)
		tileAt(grid, x + direction[0] * i, y + direction[1] * i)!.ship = ship;
	return true;
}

export function placed(grid: ShipGrid): Set<number> {
	const ships = new Set<number>();
	forEachTile(grid, (tile) => {
		if (tile.ship) ships.add(tile.ship);
	});
	return ships;
}

const afloat = (grid: ShipGrid, ship: number) => {
	let left = false;
	forEachTile(grid, (tile) => {
		if (tile.ship === ship && !tile.attacked) left = true;
	});
	return left;
};

/** How many of the fleet's ships still have a square that hasn't been hit. */
export const shipsLeft = (grid: ShipGrid) =>
	FLEET.filter((ship) => afloat(grid, ship)).length;

export type Shot =
	| { result: "miss" }
	| { result: "hit" }
	| { result: "sunk"; ship: number }
	| { result: "won"; ship: number };

/** Fires at (x, y), which hasn't been fired at yet. */
export function fire(grid: ShipGrid, x: number, y: number): Shot {
	const tile = tileAt(grid, x, y)!;
	tile.attacked = true;
	if (!tile.ship) return { result: "miss" };
	if (afloat(grid, tile.ship)) return { result: "hit" };
	if (shipsLeft(grid) === 0) return { result: "won", ship: tile.ship };
	return { result: "sunk", ship: tile.ship };
}
