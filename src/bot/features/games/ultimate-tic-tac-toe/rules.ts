// 3x3 grid of tic tac toe games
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

type MegaTile = OneGrid | Color | "~";
type MegaGrid = Grid<MegaTile>;
type OneGrid = Grid<OneTile>;
type OneTile = Color | null;
type Color = "x" | "o";

function checkTie(board: Grid<MegaTile | OneTile>) {
	return findTiles(board, (q) => typeof q !== "string").length === 0;
}

function checkWin(board: Grid<MegaTile | OneTile>, placed: Position): boolean {
	const tile = tileAt(board, ...placed);
	if (tile !== "x" && tile !== "o")
		throw new Error("checkWin called at invalid location");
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

const megatiles = {
	// a tie: T I E in regional-indicator letters; the zero-width spaces between them stop
	// Discord from joining the letters into a flag
	"~": ["⬛⬛⬛", "🇹​🇮​🇪", "⬛⬛⬛"],
	x: ["🟩⬛🟩", "⬛🟩⬛", "🟩⬛🟩"],
	o: ["⬛🟥⬛", "🟥🟥🟥", "⬛🟥⬛"],
};

export type UltimateTicTacToe = {
	board: MegaGrid;
	players: { x: Player; o: Player };
	status:
		| { s: "playing"; turn: Color; board: number | "pick"; back?: boolean } // if board is full, pick which board to play on
		| { s: "winner"; winner: Player; reason: string; gaveUp?: true }
		| { s: "tie" };
};

function toXY(v: number): Position {
	return [v % 3, (v - (v % 3)) / 3];
}

function joinBetween<T>(
	a: T[],
	cb: () => T,
	xtramode: "startend" | "between" = "between",
): T[] {
	const res: T[] = [];
	a.forEach((itm, i) => {
		if (i !== 0 || xtramode !== "between") res.push(cb());
		res.push(itm);
		if (i === a.length - 1 && xtramode === "startend") res.push(cb());
	});
	return res;
}

function getMoves(state: UltimateTicTacToe): Move<UltimateTicTacToe>[] {
	if (state.status.s !== "playing")
		throw new Error("Get moves called while game over");

	const turn = state.status.turn;

	// check if target board is "pick"
	// if so, choose which board
	if (state.status.board === "pick") {
		const resmoves: Move<UltimateTicTacToe>[] = [];
		forEachTile(state.board, (tile, x, y) => {
			if (typeof tile === "string") return;
			resmoves.push({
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
		return resmoves;
	}
	const onboard = state.status.board;

	// else, choose where to go on that board
	const resmoves: Move<UltimateTicTacToe>[] = [];

	const [tx, ty] = toXY(onboard);
	/** the small board being played on, in `of` */
	const smallBoard = (of: UltimateTicTacToe) =>
		tileAt(of.board, tx, ty) as Grid<OneTile>;

	forEachTile(smallBoard(state), (tile, x, y) => {
		if (tile === "x" || tile === "o") return; // invalid move
		resmoves.push({
			button: tileset.buttons[y * 3 + x]!, // a square of the 3 by 3 board
			player: state.players[turn],
			apply: (state) => {
				const minitile = smallBoard(state);
				setTile(minitile, x, y, turn);
				if (checkWin(minitile, [x, y])) {
					setTile(state.board, tx, ty, turn);
					if (checkWin(state.board, [tx, ty])) {
						state.status = {
							s: "winner",
							winner: state.players[turn],
							reason: "Three boards in a row",
						};
					} else if (checkTie(state.board)) {
						state.status = { s: "tie" };
					}
				} else if (checkTie(minitile)) {
					setTile(state.board, tx, ty, "~");
					if (checkTie(state.board)) {
						state.status = { s: "tie" };
					}
				}
				if (state.status.s === "playing") {
					const bv = tileAt(state.board, x, y);
					const bsel = typeof bv === "string" ? "pick" : y * 3 + x;
					state.status = {
						s: "playing",
						turn: turn === "x" ? "o" : "x",
						board: bsel,
					};
				}
				return state;
			},
		});
	});
	if (state.status.back) {
		resmoves.push({
			button: tileset.backbtn,
			player: state.players[turn],
			apply: (state) => {
				state.status = { s: "playing", turn, board: "pick" };
				return state;
			},
		});
	}
	return resmoves;
}
/** Whose turn it is, or how the game ended. */
function statusLine(state: UltimateTicTacToe): string {
	const status = state.status;
	if (status.s === "winner")
		return resultLine(status.winner.id, status.reason);
	if (status.s === "tie") return resultLine(undefined);
	return `<@${state.players[status.turn].id}>'s turn (${tileset[status.turn]})`;
}

function render(state: UltimateTicTacToe) {
	// when picking a 3x3 grid to play on
	// show all empty tiles as numbers.
	// each grid numbered 1-9

	// when picking normally, show blank tiles
	// and only the grid that is yours has real numbers.

	const statusbar = statusLine(state);

	// make tiles like
	const renderedBoard = drawGridBlocks(state.board, 3, (tile, x, y) => {
		if (typeof tile === "string") return megatiles[tile];
		return drawGrid(tile, (tyle, tx, ty) => {
			if (tyle) return tileset[tyle];
			if (state.status.s === "playing") {
				if (state.status.board === "pick")
					return tileset.buttons[y * 3 + x]!; // squares of 3 by 3 boards
				if (state.status.board === y * 3 + x)
					return tileset.buttons[ty * 3 + tx]!;
			}
			return tileset.blank;
		}).split("\n");
	});

	// do some magic to outline all tiles with 1 layer of black tiles
	const rbth: string[][][] = joinBetween(
		renderedBoard.map((q) =>
			q.map((v) => joinBetween(v, () => "⬛", "startend")),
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
		"startend",
	);

	// resulting structure looks like this (numbers represent # of emojis in a string)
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

	// do some magic to outline either the current board or the whole map depending on what is available rn
	if (state.status.s === "playing") {
		if (state.status.board === "pick") {
			rbth.forEach((fl, yv) => {
				for (const fq of fl) {
					let lim = [0, 6];
					if (yv === 0 || yv === 6) lim = [0, 1, 2, 3, 4, 5, 6];
					for (const i of lim) {
						fq[i] = fq[i]!.split("⬛").join("🟨"); // each line has 7 parts
					}
				}
			});
		} else {
			// surround
			const [x, y] = toXY(state.status.board);
			const [rx, ry] = [x * 2 + 1, y * 2 + 1];
			const fixlines = rbth.slice(ry - 1, ry + 2);
			for (const fixlinel of fixlines) {
				for (const fixline of fixlinel) {
					for (let i = rx - 1; i < rx + 2; i++) {
						fixline[i] = fixline[i]!.split("⬛").join("🟨"); // each line has 7 parts
					}
				}
			}
		}
	}

	const finalboard = rbth
		.map((q) => q.map((i) => i.join("")).join("\n"))
		.join("\n");
	return `
**Ultimate Tic Tac Toe**
${statusbar}
==============
${finalboard}
==============
`;
}

function setup(players: string[]): UltimateTicTacToe {
	return {
		board: createGrid<MegaTile>(3, 3, () => createGrid(3, 3, () => null)),
		players: {
			// setup is given the two players
			x: { id: players[0]! }, // person who ran the command
			o: { id: players[1]! }, // next person to join
		},
		status: { s: "playing", turn: "x", board: "pick" },
	};
}

function checkGameOver(state: UltimateTicTacToe): boolean {
	return state.status.s === "winner" || state.status.s === "tie";
}

export const ultimateTicTacToeRules: BoardRules<UltimateTicTacToe> = {
	setup(players) {
		return setup(players.map((pl) => pl.id));
	},
	moves: getMoves,
	isOver: checkGameOver,
	render,
};
