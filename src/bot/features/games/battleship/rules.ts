// Battleship's rules, without Discord: the ships, placing them, firing at a grid.

import { forEachTile, tileAt, createGrid, type Grid } from "../shared/grid";

/** One of the five ships of a fleet: its key in SHIPS. */
export type ShipNumber = 1 | 2 | 3 | 4 | 5;
/** A tile with no ship; stored as 0 in saved games. */
export const WATER = 0;
/** `ship`: which ship is on it, or WATER */
export type Tile = { ship: ShipNumber | typeof WATER; attacked: boolean };
export type ShipGrid = Grid<Tile>;

export const SIZE = 10;
export const SHIPS: {
	[n in ShipNumber]: { length: number; color: string; name: string };
} = {
	1: { length: 5, color: "🟫", name: "Carrier" },
	2: { length: 4, color: "🟩", name: "Battleship" },
	3: { length: 3, color: "🟧", name: "Cruiser" },
	4: { length: 3, color: "🟪", name: "Submarine" },
	5: { length: 2, color: "🟥", name: "Destroyer" },
};
/** the ships a player places */
export const FLEET: readonly ShipNumber[] = [1, 2, 3, 4, 5];

/** Whether `n` (from a press's custom_id or a stored state) is a ship of the fleet. */
export const isShip = (n: number): n is ShipNumber =>
	(FLEET as readonly number[]).includes(n);

/** The ways a ship can point from its first square, with their buttons' labels. */
export const DIRECTIONS = [
	[-1, 0, "←"],
	[0, 1, "↓"],
	[0, -1, "↑"],
	[1, 0, "→"],
] as const;

export const emptyGrid = (): ShipGrid =>
	createGrid(SIZE, SIZE, (): Tile => ({ ship: WATER, attacked: false }));

/** "B4": the square's letter and number */
export const squareName = (x: number, y: number) =>
	String.fromCharCode(0x41 + x) + (y + 1);

/** Where a ship goes: its first square (x, y) and the step (dx, dy) to each next one. */
export type Placement = {
	ship: number;
	x: number;
	y: number;
	direction: readonly [number, number];
};

/**
 * Whether the ship fits there, apart from where it is now. The direction and the ship
 * come from a press's custom_id, so anything but one step across or down and a ship of
 * the fleet doesn't fit.
 */
export function shipFits(
	grid: ShipGrid,
	{ ship, x, y, direction: [dx, dy] }: Placement,
): boolean {
	if (Math.abs(dx) + Math.abs(dy) !== 1 || !Number.isInteger(dx + dy))
		return false;
	if (!isShip(ship)) return false;
	for (let i = 0; i < SHIPS[ship].length; i++) {
		const tile = tileAt(grid, x + dx * i, y + dy * i);
		if (!tile || (tile.ship !== WATER && tile.ship !== ship)) return false;
	}
	return true;
}

/** Moves the ship there; false if it doesn't fit. */
export function placeShip(grid: ShipGrid, placement: Placement): boolean {
	const { ship, x, y, direction } = placement;
	if (!isShip(ship) || !shipFits(grid, placement)) return false;
	forEachTile(grid, (tile) => {
		if (tile.ship === ship) tile.ship = WATER;
	});
	for (let i = 0; i < SHIPS[ship].length; i++)
		tileAt(grid, x + direction[0] * i, y + direction[1] * i)!.ship = ship;
	return true;
}

export function placed(grid: ShipGrid): Set<ShipNumber> {
	const ships = new Set<ShipNumber>();
	forEachTile(grid, (tile) => {
		if (tile.ship !== WATER) ships.add(tile.ship);
	});
	return ships;
}

const afloat = (grid: ShipGrid, ship: ShipNumber) => {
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
	| { result: "sunk"; ship: ShipNumber }
	| { result: "won"; ship: ShipNumber };

/** Fires at (x, y), which hasn't been fired at yet. */
export function fireShot(grid: ShipGrid, x: number, y: number): Shot {
	const tile = tileAt(grid, x, y)!;
	tile.attacked = true;
	if (tile.ship === WATER) return { result: "miss" };
	if (afloat(grid, tile.ship)) return { result: "hit" };
	if (shipsLeft(grid) === 0) return { result: "won", ship: tile.ship };
	return { result: "sunk", ship: tile.ship };
}
