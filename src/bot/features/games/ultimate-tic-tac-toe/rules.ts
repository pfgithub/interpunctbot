// Ultimate tic tac toe's rules, without Discord: a 3 by 3 board of tic tac toe boards.

import { resultLine } from "../shared/game-over";
import {
	type Grid,
	type Position,
	createGrid,
	drawGrid,
	drawGridBlocks,
	findTiles,
	forEachTile,
	inARow,
	setTile,
	tileAt,
} from "../shared/grid";
import { type BoardRules, type Move, type Player } from "../shared/board-rules";

/** A square of the big board: a small board still being played, won, or tied ("~"). */
type BigSquare = SmallBoard | Color | "~";
type SmallBoard = Grid<SmallSquare>;
type SmallSquare = Color | null;
type Color = "x" | "o";

/** Whether no square of `board` is left to play (on the big board: no small board). */
function isFull(board: Grid<BigSquare | SmallSquare>) {
	return findTiles(board, (q) => typeof q !== "string").length === 0;
}

/** Whether the mark just placed at `placed` makes three in a row. */
function isWin(
	board: Grid<BigSquare | SmallSquare>,
	placed: Position,
): boolean {
	const tile = tileAt(board, ...placed);
	if (tile !== "x" && tile !== "o")
		throw new Error("isWin called at invalid location");
	return inARow(
		(x, y) => tileAt(board, x, y),
		placed,
		3,
		(t) => t === tile,
	);
}

export const tileset = {
	x: "❎",
	o: "🅾️",
	blank: "⬜",
	backbtn: "↩️",
	buttons: ["1️⃣", "2⃣", "3⃣", "4⃣", "5⃣", "6⃣", "7⃣", "8⃣", "9⃣"],
};

/** A won or tied small board, drawn as 3 lines of 3. */
const bigSquares = {
	// a tie: T I E in regional-indicator letters; the zero-width spaces between them stop
	// Discord from joining the letters into a flag
	"~": ["⬛⬛⬛", "🇹​🇮​🇪", "⬛⬛⬛"],
	x: ["🟩⬛🟩", "⬛🟩⬛", "🟩⬛🟩"],
	o: ["⬛🟥⬛", "🟥🟥🟥", "⬛🟥⬛"],
};

export type UltimateTicTacToe = {
	board: Grid<BigSquare>;
	players: { x: Player; o: Player };
	status:
		// `board`: the small board to play on (0 to 8), or "pick" one; `back`: the board
		// was picked this turn, so ⎌ can pick another
		| { s: "playing"; turn: Color; board: number | "pick"; back?: boolean }
		| { s: "winner"; winner: Player; reason: string; gaveUp?: true }
		| { s: "tie" };
};

function toXY(v: number): Position {
	return [v % 3, (v - (v % 3)) / 3];
}

/** `items` with `border()` before, between and after them. */
function bordered<T>(items: T[], border: () => T): T[] {
	return [border(), ...items.flatMap((item) => [item, border()])];
}

function movesOf(state: UltimateTicTacToe): Move<UltimateTicTacToe>[] {
	if (state.status.s !== "playing")
		throw new Error("movesOf called while game over");

	const turn = state.status.turn;

	// no board to play on yet: pick one that is still being played
	if (state.status.board === "pick") {
		const picks: Move<UltimateTicTacToe>[] = [];
		forEachTile(state.board, (tile, x, y) => {
			if (typeof tile === "string") return;
			picks.push({
				button: tileset.buttons[y * 3 + x]!, // a square of the 3 by 3 board
				player: state.players[turn],
				apply: (state) => {
					state.status = {
						s: "playing",
						turn,
						board: y * 3 + x,
						back: true,
					};
					return state;
				},
			});
		});
		return picks;
	}

	// a square of the small board being played on
	const moves: Move<UltimateTicTacToe>[] = [];

	const [tx, ty] = toXY(state.status.board);
	/** the small board being played on, in `of` */
	const smallBoard = (of: UltimateTicTacToe) =>
		tileAt(of.board, tx, ty) as SmallBoard;

	forEachTile(smallBoard(state), (tile, x, y) => {
		if (tile === "x" || tile === "o") return; // taken
		moves.push({
			button: tileset.buttons[y * 3 + x]!, // a square of the 3 by 3 board
			player: state.players[turn],
			apply: (state) => {
				const small = smallBoard(state);
				setTile(small, x, y, turn);
				if (isWin(small, [x, y])) {
					setTile(state.board, tx, ty, turn);
					if (isWin(state.board, [tx, ty])) {
						state.status = {
							s: "winner",
							winner: state.players[turn],
							reason: "Three boards in a row",
						};
					} else if (isFull(state.board)) {
						state.status = { s: "tie" };
					}
				} else if (isFull(small)) {
					setTile(state.board, tx, ty, "~");
					if (isFull(state.board)) {
						state.status = { s: "tie" };
					}
				}
				if (state.status.s === "playing") {
					// the next player plays on the board at the square just played, or
					// picks one if that board is over
					const next = tileAt(state.board, x, y);
					state.status = {
						s: "playing",
						turn: turn === "x" ? "o" : "x",
						board: typeof next === "string" ? "pick" : y * 3 + x,
					};
				}
				return state;
			},
		});
	});
	if (state.status.back) {
		moves.push({
			button: tileset.backbtn,
			player: state.players[turn],
			apply: (state) => {
				state.status = { s: "playing", turn, board: "pick" };
				return state;
			},
		});
	}
	return moves;
}

/** Whose turn it is, or how the game ended. */
function statusLine(state: UltimateTicTacToe): string {
	const status = state.status;
	if (status.s === "winner")
		return resultLine(status.winner.id, status.reason);
	if (status.s === "tie") return resultLine(undefined);
	return `<@${state.players[status.turn].id}>'s turn (${tileset[status.turn]})`;
}

/**
 * The board, outlined in black. Picking a board: every open square shows its board's
 * number, and the whole board is outlined in yellow. Else only the board being played on
 * shows its squares' numbers, and only it is outlined in yellow.
 */
function render(state: UltimateTicTacToe) {
	const drawnBoards = drawGridBlocks(state.board, 3, (tile, x, y) => {
		if (typeof tile === "string") return bigSquares[tile];
		return drawGrid(tile, (square, tx, ty) => {
			if (square) return tileset[square];
			if (state.status.s === "playing") {
				if (state.status.board === "pick")
					return tileset.buttons[y * 3 + x]!; // squares of 3 by 3 boards
				if (state.status.board === y * 3 + x)
					return tileset.buttons[ty * 3 + tx]!;
			}
			return tileset.blank;
		}).split("\n");
	});

	// a black line around and between the small boards
	const lines: string[][][] = bordered(
		drawnBoards.map((boardRow) =>
			boardRow.map((line) => bordered(line, () => "⬛")),
		),
		() => [
			[
				"⬛",
				"⬛".repeat(3),
				"⬛",
				"⬛".repeat(3),
				"⬛",
				"⬛".repeat(3),
				"⬛",
			],
		],
	);

	// each line is 7 strings of 1 or 3 emoji (numbers: emoji per string)
	// [
	//  [[1 3 1 3 1 3 1]]
	//  [[1 3 1 3 1 3 1]
	//   [1 3 1 3 1 3 1]
	//   [1 3 1 3 1 3 1]]
	//  [[1 3 1 3 1 3 1]]
	//  [[1 3 1 3 1 3 1]
	//   [1 3 1 3 1 3 1]
	//   [1 3 1 3 1 3 1]]
	//  [[1 3 1 3 1 3 1]]
	//  [[1 3 1 3 1 3 1]
	//   [1 3 1 3 1 3 1]
	//   [1 3 1 3 1 3 1]]
	//  [[1 3 1 3 1 3 1]]
	// ]

	const yellow = (line: string[], i: number) => {
		line[i] = line[i]!.split("⬛").join("🟨"); // each line has 7 parts
	};
	if (state.status.s === "playing") {
		if (state.status.board === "pick") {
			// the outline of the whole board
			lines.forEach((group, row) => {
				const edge = row === 0 || row === 6;
				for (const line of group)
					for (const i of edge ? [0, 1, 2, 3, 4, 5, 6] : [0, 6])
						yellow(line, i);
			});
		} else {
			// the outline of the board being played on
			const [x, y] = toXY(state.status.board);
			const [cx, cy] = [x * 2 + 1, y * 2 + 1];
			for (const group of lines.slice(cy - 1, cy + 2))
				for (const line of group)
					for (let i = cx - 1; i < cx + 2; i++) yellow(line, i);
		}
	}

	const drawn = lines
		.map((group) => group.map((line) => line.join("")).join("\n"))
		.join("\n");
	return `
**Ultimate Tic Tac Toe**
${statusLine(state)}
==============
${drawn}
==============
`;
}

function setup(players: string[]): UltimateTicTacToe {
	return {
		board: createGrid<BigSquare>(3, 3, () => createGrid(3, 3, () => null)),
		players: {
			// setup is given the two players
			x: { id: players[0]! }, // person who ran the command
			o: { id: players[1]! }, // next person to join
		},
		status: { s: "playing", turn: "x", board: "pick" },
	};
}

export const ultimateTicTacToeRules: BoardRules<UltimateTicTacToe> = {
	setup(players) {
		return setup(players.map((player) => player.id));
	},
	moves: movesOf,
	isOver: (state) => state.status.s === "winner" || state.status.s === "tie",
	render,
};
