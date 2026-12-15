import {
	type Grid,
	createGrid,
	drawGrid,
	inARow,
	setTile,
	tileAt,
	walkGrid,
} from "../shared/grid";
import { resultLine } from "../shared/game-over";
import { type BoardRules, type Move, type Player } from "../shared/board-rules";
import { emoji } from "../../../framework";

type Color = "r" | "y";

type Piece = { color?: Color };

export type Connect4 = {
	board: Grid<Piece>;
	turn: Color;
	players: { r: Player; y: Player };
	status:
		| { s: "playing" }
		| { s: "winner"; winner: Player; reason: string; gaveUp?: true }
		| { s: "tie" };
};

export const tileset = {
	r: emoji("e_r"),
	y: emoji("e_y"),
	empty: emoji("e_w"),
	buttons: ["1️⃣", "2⃣", "3⃣", "4⃣", "5⃣", "6⃣", "7⃣"],
	laneHeadings: [
		emoji("number1"),
		emoji("number2"),
		emoji("number3"),
		emoji("number4"),
		emoji("number5"),
		emoji("number6"),
		emoji("number7"),
	],
};

/** How to win, under the board and in the Rules answer. */
export const GOAL =
	"Try to get 4 in a row in any direction, including diagonal.";

function checkWin(gameState: Connect4, placed: [number, number]): boolean {
	const tile = tileAt(gameState.board, ...placed)!;
	if (!tile.color) throw new Error("checkWin called at invalid location");
	return inARow(
		(x, y) => tileAt(gameState.board, x, y),
		placed,
		4,
		(t) => t.color === tile.color,
	);
}

/** Where a piece dropped in each column that isn't full lands. */
function landings(gameState: Connect4): [number, number][] {
	const out: [number, number][] = [];
	for (let tx = 0; tx < 7; tx++) {
		const found = walkGrid(gameState.board, [tx, 0], (tile, x, y) => {
			return tile.color ? "previous" : [x, y + 1];
		});
		if (found) out.push([found.x, found.y]);
	}
	return out;
}

const checkTie = (gameState: Connect4) => landings(gameState).length === 0;

/** Whose turn it is, or how the game ended. */
function statusLine(state: Connect4): string {
	const status = state.status;
	if (status.s === "winner")
		return resultLine(status.winner.id, status.reason);
	if (status.s === "tie") return resultLine(undefined);
	return `<@${state.players[state.turn].id}>'s turn (${tileset[state.turn]})`;
}

export const connectFourRules: BoardRules<Connect4> = {
	setup(players) {
		return {
			board: createGrid(7, 6, () => ({})),
			turn: "r",
			players: {
				// setup is given the two players
				r: players[0]!, // person who ran the command
				y: players[1]!, // next person to join
			},
			status: { s: "playing" },
		};
	},
	moves(state) {
		const resmoves: Move<Connect4>[] = [];
		for (const [x, y] of landings(state)) {
			resmoves.push({
				button: tileset.buttons[x]!, // a column, 0 to 6
				player: state.players[state.turn],
				apply: (state) => {
					// changes `state` in place
					setTile(state.board, x, y, { color: state.turn });

					if (checkWin(state, [x, y])) {
						state.status = {
							s: "winner",
							winner: state.players[state.turn],
							reason: "Four in a row",
						};
					} else if (checkTie(state)) {
						state.status = {
							s: "tie",
						};
					} else state.turn = state.turn === "r" ? "y" : "r";
					return state;
				},
			});
		}
		return resmoves;
	},
	isOver(state) {
		return state.status.s === "winner" || state.status.s === "tie";
	},
	render(state: Connect4): string {
		const statusbar = statusLine(state);
		const renderedBoard = drawGrid(state.board, (tile) => {
			if (tile.color) return tileset[tile.color];
			return tileset.empty;
		});
		return `
**Connect 4**
${statusbar}
==============
${tileset.laneHeadings.join("")}
${renderedBoard}
==============
${GOAL}`;
	},
};
