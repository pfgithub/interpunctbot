// Connect 4's rules, without Discord.

import {
	type Grid,
	createGrid,
	drawGrid,
	inARow,
	setTile,
	tileAt,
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

/** Whether the piece just placed at `placed` makes four in a row. */
function isWin(state: Connect4, placed: [number, number]): boolean {
	const tile = tileAt(state.board, ...placed)!;
	if (!tile.color) throw new Error("isWin called at invalid location");
	return inARow(
		(x, y) => tileAt(state.board, x, y),
		placed,
		4,
		(t) => t.color === tile.color,
	);
}

/** Where a piece dropped in each column that isn't full lands: above the top piece. */
function landings(state: Connect4): [number, number][] {
	const out: [number, number][] = [];
	for (let x = 0; x < state.board.w; x++) {
		let y = -1;
		while (y + 1 < state.board.h && !tileAt(state.board, x, y + 1)!.color)
			y++;
		if (y >= 0) out.push([x, y]);
	}
	return out;
}

const isFull = (state: Connect4) => landings(state).length === 0;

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
		const moves: Move<Connect4>[] = [];
		for (const [x, y] of landings(state)) {
			moves.push({
				button: tileset.buttons[x]!, // a column, 0 to 6
				player: state.players[state.turn],
				apply: (state) => {
					// changes `state` in place
					setTile(state.board, x, y, { color: state.turn });

					if (isWin(state, [x, y])) {
						state.status = {
							s: "winner",
							winner: state.players[state.turn],
							reason: "Four in a row",
						};
					} else if (isFull(state)) {
						state.status = {
							s: "tie",
						};
					} else state.turn = state.turn === "r" ? "y" : "r";
					return state;
				},
			});
		}
		return moves;
	},
	isOver(state) {
		return state.status.s === "winner" || state.status.s === "tie";
	},
	render(state: Connect4): string {
		const drawn = drawGrid(state.board, (tile) =>
			tile.color ? tileset[tile.color] : tileset.empty,
		);
		return `
**Connect 4**
${statusLine(state)}
==============
${tileset.laneHeadings.join("")}
${drawn}
==============
${GOAL}`;
	},
};
