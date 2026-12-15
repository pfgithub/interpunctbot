// Battleship boards posted before the game was finished (battleship/game.ts): only the
// board setup worked there. The player who started places their ships with a crosshair;
// the other board and firing don't do anything. They keep working as they did.

import { OTHER_KINDS } from "../shared/kinds";
import { element } from "../../../framework";
import {
	boardForEach,
	boardGet,
	boardMap,
	boardRender,
	makeBoard,
	type Board,
} from "../shared/board";
import {
	GAME_USAGE,
	declarative,
	err,
	names,
	type BoardButton,
	type DeclarativeBoard,
	type Game,
} from "../shared/button-games";
import { SHIPS, type Tile } from "./rules";

export type BattleshipOldBoardState = {
	your_board: Board<Tile>;
	their_board: Board<Tile>;
	initiator: string;
	crosshair: { x?: number; y?: number };
	who: "your_board" | "their_board";
	/** ships[n]: ship n still has to be placed (ships[0] is unused) */
	ships: boolean[];
	/** choosing ship `ship` (0: none yet) and where it goes from the crosshair */
	placing_ship?: { ship: number };
};

function range<T>(from: number, to: number, map: (v: number) => T): T[] {
	const out: T[] = [];
	for (let i = from; i <= to; i++) out.push(map(i));
	return out;
}

/** Puts ship `ship` on the board from (x, y) in direction (dx, dy); false if it doesn't fit. */
function placeShip(
	x: number,
	y: number,
	board: Board<Tile>,
	[dx, dy]: [number, number],
	ship: number,
): boolean {
	// ship numbers are 1 to 5, the ships of SHIPS
	for (let i = 0; i < SHIPS[ship]!.length; i++) {
		const tile = boardGet(board, x, y);
		if (!tile || tile.ship) return false;
		tile.ship = ship;
		x += dx;
		y += dy;
	}
	return true;
}

function build(
	state: BattleshipOldBoardState,
): DeclarativeBoard<BattleshipOldBoardState> {
	const mine = (
		label: string,
		style: BoardButton<BattleshipOldBoardState>["style"],
		name: string,
		press: () => ReturnType<BoardButton<BattleshipOldBoardState>["press"]>,
		disabled?: boolean,
	): BoardButton<BattleshipOldBoardState> => ({
		label,
		style,
		name,
		...(disabled === undefined ? {} : { disabled }),
		press: (ctx) =>
			state.initiator !== ctx.user.id
				? err("This isn't your game")
				: press(),
	});
	const grid = makeBoard(11, 11, (x, y) => {
		if (x === 0 && y === 0) return "corner";
		if (y === 0) return "letter";
		if (x === 0) return "number";
		return boardGet(state[state.who], x - 1, y - 1)!;
	});
	const { crosshair } = state;
	const content =
		".\n" +
		boardRender(grid, (tile, x, y) => {
			if (typeof tile === "string") {
				if (tile === "corner") return "🟦";
				if (x - 1 === crosshair.x) return "🟦";
				if (y - 1 === crosshair.y) return "🟦";
				if (tile === "letter")
					return String.fromCodePoint(0x1f1e6 + x - 1) + "​";
				return (+y % 10) + "️⃣";
			}
			const onX = x - 1 === crosshair.x;
			const onY = y - 1 === crosshair.y;
			if (state.who === "your_board") {
				// a 0 or 1 index into two emoji
				if (tile.attacked) return [..."🔄❎"][+!!tile.ship]!;
				if (tile.ship && state.placing_ship?.ship !== tile.ship)
					return SHIPS[tile.ship]!.color; // a placed ship's number, 1 to 5
				if (state.placing_ship) {
					if (onX && onY) return "🔳";
				} else if (onX !== onY) return "⬛";
				return "🟦";
			}
			if (tile.attacked) return [..."🟦🟥"][+!!tile.ship]!; // a 0 or 1 index
			if (onX !== onY) return "🟧";
			return "⬛";
		});
	const placing = state.placing_ship;
	if (placing)
		return {
			content,
			rows: [
				[
					mine("< Back", "secondary", "START", () => {
						state.placing_ship = undefined;
						return { state };
					}),
				],
				range(1, 5, (ship) =>
					mine(
						// ship is 1 to 5
						SHIPS[ship]!.color.repeat(SHIPS[ship]!.length),
						placing.ship === ship
							? "accept"
							: state.ships[ship]
								? "primary"
								: "secondary",
						"SHIP," + ship,
						() => {
							state.placing_ship = { ship };
							return { state };
						},
						placing.ship === ship,
					),
				),
				(
					[
						[-1, 0, "←"],
						[0, 1, "↓"],
						[0, -1, "↑"],
						[1, 0, "→"],
					] as const
				).map(([dx, dy, label]) =>
					mine(
						label,
						placing.ship ? "primary" : "secondary",
						"PUT" + dx + "," + dy,
						() => {
							const ship = placing.ship;
							boardForEach(state.your_board, (tile) => {
								if (tile.ship === ship) tile.ship = 0;
							});
							placeShip(
								crosshair.x!,
								crosshair.y!,
								state.your_board,
								[dx, dy],
								ship,
							);
							state.placing_ship = undefined;
							state.ships[ship] = false;
							state.crosshair = {};
							return { state };
						},
						!placing.ship ||
							!placeShip(
								crosshair.x!,
								crosshair.y!,
								// a copy without this ship, so it can move
								boardMap(state.your_board, (tile) =>
									tile.ship === placing.ship
										? { ...tile, ship: 0 }
										: { ...tile },
								),
								[dx, dy],
								placing.ship,
							),
					),
				),
			],
		};
	const axis = (mode: "x" | "y", n: number) =>
		mine(
			mode === "x"
				? String.fromCodePoint(0x41 + n)
				: String((n + 1) % 10),
			crosshair[mode] === n ? "primary" : "secondary",
			"NUM," + mode + "," + n,
			() => {
				crosshair[mode] = crosshair[mode] === n ? undefined : n;
				return { state };
			},
		);
	const aimed = crosshair.x == null || crosshair.y == null;
	return {
		content,
		rows: [
			[
				mine(
					"Go to " +
						(state.who === "your_board" ? "their" : "your") +
						" board",
					"secondary",
					"GOTO",
					() => {
						state.who =
							state.who === "your_board"
								? "their_board"
								: "your_board";
						state.crosshair = {};
						return { state };
					},
				),
				...(state.who === "your_board"
					? [
							mine(
								"Place Ship",
								state.ships.every((s) => !s)
									? "secondary"
									: "primary",
								"SHIPS",
								() => {
									state.placing_ship = { ship: 0 };
									return { state };
								},
								aimed,
							),
							mine(
								"Ready",
								"accept",
								"START",
								() => ({ state }),
								!state.ships.every((s) => !s),
							),
						]
					: [
							mine(
								"Fire!",
								"deny",
								"FIRE",
								() => {
									boardGet(
										state.their_board,
										crosshair.x!,
										crosshair.y!,
									)!.attacked = true;
									state.crosshair = {};
									return { state };
								},
								aimed,
							),
						]),
			],
			range(0, 4, (n) => axis("x", n)),
			range(5, 9, (n) => axis("x", n)),
			range(0, 4, (n) => axis("y", n)),
			range(5, 9, (n) => axis("y", n)),
		],
	};
}

export const battleshipOldBoard: Game<BattleshipOldBoardState> = element<
	BattleshipOldBoardState,
	string
>({
	kind: OTHER_KINDS.battleshipOldBoard,
	usageKey: GAME_USAGE,
	...names,
	...declarative(build),
});
