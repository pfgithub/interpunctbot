// Battleship boards posted before the game was finished (battleship/game.ts): only the
// board setup worked there. The player who started places their ships with a crosshair;
// the other board and firing don't do anything. They keep working as they did.

import { OTHER_KINDS } from "../shared/kinds";
import { element } from "../../../framework";
import { tileAt, drawGrid, createGrid, range, type Grid } from "../shared/grid";
import {
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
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
	placeShip,
	shipFits,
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

type Button = BoardButton<BattleshipOldBoardState>;
type Press = () => ReturnType<Button["press"]>;
/** Makes buttons only the player who started can press. */
type Mine = (
	button: Pick<Button, "label" | "style" | "name" | "disabled">,
	press: Press,
) => Button;

function mineFor(state: BattleshipOldBoardState): Mine {
	return (button, press) => ({
		...button,
		press: (ctx) =>
			state.initiator !== ctx.user.id
				? refuse("This isn't your game.")
				: press(),
	});
}

/** The emoji for one ship tile, on either board. */
function tileEmoji(
	state: BattleshipOldBoardState,
	tile: Tile,
	onX: boolean,
	onY: boolean,
): string {
	if (state.who === "your_board") {
		// a 0 or 1 index into two emoji
		if (tile.attacked) return [..."🔄❎"][+!!tile.ship]!;
		if (tile.ship !== WATER && state.placing_ship?.ship !== tile.ship)
			return SHIPS[tile.ship].color;
		if (state.placing_ship) {
			if (onX && onY) return "🔳";
		} else if (onX !== onY) return "⬛";
		return "🟦";
	}
	if (tile.attacked) return [..."🟦🟥"][+!!tile.ship]!; // a 0 or 1 index
	if (onX !== onY) return "🟧";
	return "⬛";
}

/** The board shown, with its letter and number edges and the crosshair. */
function drawBoard(state: BattleshipOldBoardState): string {
	const grid = createGrid(11, 11, (x, y) => {
		if (x === 0 && y === 0) return "corner";
		if (y === 0) return "letter";
		if (x === 0) return "number";
		return tileAt(state[state.who], x - 1, y - 1)!;
	});
	const { crosshair } = state;
	return (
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
			return tileEmoji(
				state,
				tile,
				x - 1 === crosshair.x,
				y - 1 === crosshair.y,
			);
		})
	);
}

/** A ship's button on these boards: green while it's being placed, blue once placed, grey before. */
function oldShipStyle(
	ship: number,
	picked: number,
	ships: readonly boolean[],
): "accept" | "primary" | "secondary" {
	if (ship === picked) return "accept";
	return ships[ship] ? "primary" : "secondary";
}

/** The buttons while placing a ship: back, the fleet, and the directions. */
function placingRows(
	state: BattleshipOldBoardState,
	placing: { ship: number },
	mine: Mine,
): Button[][] {
	const { crosshair } = state;
	return [
		[
			mine({ label: "< Back", style: "secondary", name: "START" }, () => {
				state.placing_ship = undefined;
				return { state };
			}),
		],
		FLEET.map((ship) =>
			mine(
				{
					label: SHIPS[ship].color.repeat(SHIPS[ship].length),
					style: oldShipStyle(ship, placing.ship, state.ships),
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
						!shipFits(state.your_board, {
							x: crosshair.x!,
							y: crosshair.y!,
							direction: [dx, dy],
							ship: placing.ship,
						}),
				},
				() => {
					const ship = placing.ship;
					// a press from an older render, where it doesn't fit now: the
					// board as it is
					if (
						!placeShip(state.your_board, {
							x: crosshair.x!,
							y: crosshair.y!,
							direction: [dx, dy],
							ship,
						})
					)
						return { state };
					state.placing_ship = undefined;
					state.ships[ship] = false;
					state.crosshair = {};
					return { state };
				},
			),
		),
	];
}

/** On your board: place a ship, and start once every ship is placed. */
function yourBoardButtons(
	state: BattleshipOldBoardState,
	notAimed: boolean,
	mine: Mine,
): Button[] {
	return [
		mine(
			{
				label: "Place Ship",
				style: state.ships.every((s) => !s) ? "secondary" : "primary",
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
	];
}

/** On their board: fire at the crosshair. */
function fireButton(
	state: BattleshipOldBoardState,
	notAimed: boolean,
	mine: Mine,
): Button {
	const { crosshair } = state;
	return mine(
		{ label: "Fire!", style: "deny", name: "FIRE", disabled: notAimed },
		() => {
			const { x, y } = crosshair;
			// a press from an older render, with nothing aimed at now: the
			// board as it is
			if (x === undefined || y === undefined) return { state };
			tileAt(state.their_board, x, y)!.attacked = true;
			state.crosshair = {};
			return { state };
		},
	);
}

/** The buttons while aiming: switch boards, the board's action, and the crosshair. */
function aimingRows(state: BattleshipOldBoardState, mine: Mine): Button[][] {
	const { crosshair } = state;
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
	return [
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
				? yourBoardButtons(state, notAimed, mine)
				: [fireButton(state, notAimed, mine)]),
		],
		range(0, 4, (n) => axis("x", n)),
		range(5, 9, (n) => axis("x", n)),
		range(0, 4, (n) => axis("y", n)),
		range(5, 9, (n) => axis("y", n)),
	];
}

function build(
	state: BattleshipOldBoardState,
): DeclarativeBoard<BattleshipOldBoardState> {
	const mine = mineFor(state);
	const content = drawBoard(state);
	const placing = state.placing_ship;
	if (placing) return { content, rows: placingRows(state, placing, mine) };
	return { content, rows: aimingRows(state, mine) };
}

export const battleshipOldBoard: Game<BattleshipOldBoardState> = element({
	kind: OTHER_KINDS.battleshipOldBoard,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	...declarativeBoard(build),
});
