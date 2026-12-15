// Battleship boards posted before the game was finished (battleship/game.ts): only the
// board setup worked there. The player who started places their ships with a crosshair;
// the other board and firing don't do anything. They keep working as they did.

import { OTHER_KINDS } from "../shared/kinds";
import { element } from "../../../framework";
import { tileAt, drawGrid, createGrid, range, type Grid } from "../shared/grid";
import {
	GAME_USAGE_KEY,
	buttonNameCodec,
	refuse,
	type Game,
} from "../shared/game";
import {
	declarativeBoard,
	type BoardButton,
	type DeclarativeBoard,
} from "../shared/declarative-board";
import {
	DIRECTIONS,
	FLEET,
	SHIPS,
	WATER,
	fits,
	place,
	type Tile,
} from "./rules";

export type BattleshipOldBoardState = {
	your_board: Grid<Tile>;
	their_board: Grid<Tile>;
	initiator: string;
	crosshair: { x?: number; y?: number };
	who: "your_board" | "their_board";
	/** ships[n]: ship n still has to be placed (ships[0] is unused) */
	ships: boolean[];
	/** choosing ship `ship` (0: none yet) and where it goes from the crosshair */
	placing_ship?: { ship: number };
};

function build(
	state: BattleshipOldBoardState,
): DeclarativeBoard<BattleshipOldBoardState> {
	/** A button only the player who started can press. */
	const mine = (
		button: Pick<
			BoardButton<BattleshipOldBoardState>,
			"label" | "style" | "name" | "disabled"
		>,
		press: () => ReturnType<BoardButton<BattleshipOldBoardState>["press"]>,
	): BoardButton<BattleshipOldBoardState> => ({
		...button,
		press: (ctx) =>
			state.initiator !== ctx.user.id
				? refuse("This isn't your game.")
				: press(),
	});
	const grid = createGrid(11, 11, (x, y) => {
		if (x === 0 && y === 0) return "corner";
		if (y === 0) return "letter";
		if (x === 0) return "number";
		return tileAt(state[state.who], x - 1, y - 1)!;
	});
	const { crosshair } = state;
	const content =
		".\n" +
		drawGrid(grid, (tile, x, y) => {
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
				if (
					tile.ship !== WATER &&
					state.placing_ship?.ship !== tile.ship
				)
					return SHIPS[tile.ship].color;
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
					mine(
						{ label: "< Back", style: "secondary", name: "START" },
						() => {
							state.placing_ship = undefined;
							return { state };
						},
					),
				],
				FLEET.map((ship) =>
					mine(
						{
							label: SHIPS[ship].color.repeat(SHIPS[ship].length),
							style:
								placing.ship === ship
									? "accept"
									: state.ships[ship]
										? "primary"
										: "secondary",
							name: "SHIP," + ship,
							disabled: placing.ship === ship,
						},
						() => {
							state.placing_ship = { ship };
							return { state };
						},
					),
				),
				DIRECTIONS.map(([dx, dy, label]) =>
					mine(
						{
							label: label,
							style: placing.ship ? "primary" : "secondary",
							name: "PUT" + dx + "," + dy,
							disabled:
								!placing.ship ||
								!fits(
									state.your_board,
									crosshair.x!,
									crosshair.y!,
									[dx, dy],
									placing.ship,
								),
						},
						() => {
							const ship = placing.ship;
							// a press from an older render, where it doesn't fit now: the
							// board as it is
							if (
								!place(
									state.your_board,
									crosshair.x!,
									crosshair.y!,
									[dx, dy],
									ship,
								)
							)
								return { state };
							state.placing_ship = undefined;
							state.ships[ship] = false;
							state.crosshair = {};
							return { state };
						},
					),
				),
			],
		};
	const axis = (mode: "x" | "y", n: number) =>
		mine(
			{
				label:
					mode === "x"
						? String.fromCodePoint(0x41 + n)
						: String((n + 1) % 10),
				style: crosshair[mode] === n ? "primary" : "secondary",
				name: "NUM," + mode + "," + n,
			},
			() => {
				crosshair[mode] = crosshair[mode] === n ? undefined : n;
				return { state };
			},
		);
	const notAimed = crosshair.x == null || crosshair.y == null;
	return {
		content,
		rows: [
			[
				mine(
					{
						label:
							"Go to " +
							(state.who === "your_board" ? "their" : "your") +
							" board",
						style: "secondary",
						name: "GOTO",
					},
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
								{
									label: "Place Ship",
									style: state.ships.every((s) => !s)
										? "secondary"
										: "primary",
									name: "SHIPS",
									disabled: notAimed,
								},
								() => {
									state.placing_ship = { ship: 0 };
									return { state };
								},
							),
							mine(
								{
									label: "Ready",
									style: "accept",
									name: "START",
									disabled: !state.ships.every((s) => !s),
								},
								() => ({ state }),
							),
						]
					: [
							mine(
								{
									label: "Fire!",
									style: "deny",
									name: "FIRE",
									disabled: notAimed,
								},
								() => {
									const { x, y } = crosshair;
									// a press from an older render, with nothing aimed
									// at now: the board as it is
									if (x === undefined || y === undefined)
										return { state };
									tileAt(state.their_board, x, y)!.attacked =
										true;
									state.crosshair = {};
									return { state };
								},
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
	usageKey: GAME_USAGE_KEY,
	...buttonNameCodec,
	...declarativeBoard(build),
});
