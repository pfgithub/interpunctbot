// Checkers' rules, without Discord. A player with pieces left but no legal move gets no
// buttons: the game has no tie or no-move loss rule, so only Give Up ends it.

import {
	type Grid,
	createGrid,
	drawGrid,
	findTiles,
	forEachTile,
	tileAt,
} from "../shared/grid";
import { resultLine } from "../shared/game-over";
import { type BoardRules, type Move, type Player } from "../shared/board-rules";
import { assertNever } from "../../../../lib/assert-never";
import { emoji } from "../../../framework";

type Color = "red" | "black";

type Square = {
	bg: "black" | "white";
	piece?: {
		color: Color;
		number: number;
		king: boolean;
	};
	overlay?:
		| {
				type: "move";
				direction: "ul" | "ur" | "dl" | "dr";
		  }
		| { type: "selpiece" }
		| { type: "select" }
		| { type: "ghost" };
};

export type Checkers = {
	board: Grid<Square>;
	players: { red: Player; black: Player };
	status:
		// Pick which piece to move with
		| { s: "selectpiece"; turn: Color }
		// Move or jump with the selected piece, or pick another piece
		| { s: "moveany"; turn: Color; piece: number }
		// Jump again with the piece that just jumped
		| { s: "jump"; turn: Color; piece: number }
		| { s: "winner"; winner: Player; reason: string; gaveUp?: true };
};

export const tileset = {
	red: {
		pieces: [
			emoji("r1"),
			emoji("r2"),
			emoji("r3"),
			emoji("r4"),
			emoji("r5"),
			emoji("r6"),
			emoji("r7"),
			emoji("r8"),
			emoji("r9"),
			emoji("rA"),
			emoji("rB"),
			emoji("rC"),
		],
		selected: emoji("rs"),
		blank: emoji("rt"),
		king: emoji("rk"),
		ghost: emoji("rg"),
	},
	black: {
		pieces: [
			emoji("b1"),
			emoji("b2"),
			emoji("b3"),
			emoji("b4"),
			emoji("b5"),
			emoji("b6"),
			emoji("b7"),
			emoji("b8"),
			emoji("b9"),
			emoji("bA"),
			emoji("bB"),
			emoji("bC"),
		],
		selected: emoji("bs"),
		blank: emoji("bt"),
		king: emoji("bk"),
		ghost: emoji("bg"),
	},
	board: {
		white: emoji("et"),
		black: emoji("et_2"),
		arrows: {
			ul: emoji("ul"),
			ur: emoji("ur"),
			dl: emoji("dl"),
			dr: emoji("dr"),
		},
	},
	interaction: {
		pieces: [
			"1️⃣",
			"2⃣",
			"3⃣",
			"4⃣",
			"5⃣",
			"6⃣",
			"7⃣",
			"8⃣",
			"9⃣",
			"🇦",
			"🇧",
			"🇨",
		],
		arrows: {
			ul: "↖️",
			ur: "↗️",
			dl: "↙️",
			dr: "↘️",
		},
	},
};

/** A piece's step (or jump) from one square to another. */
type Step = {
	number: number;
	from: [number, number];
	to: [number, number];
	direction: [number, number];
};

/**
 * The pieces the player to move can pick: only those that can jump when any can (a jump
 * must be made), else those that can step. Throws once a piece is jumping or the game is
 * over.
 */
function movablePieces(
	state: Checkers,
): { position: [number, number]; number: number }[] {
	const jumpMoves = new Array<[number, number] | undefined>(12).fill(
		undefined,
	);
	const normalMoves = new Array<[number, number] | undefined>(12).fill(
		undefined,
	);

	if (state.status.s === "winner") throw new Error("Game already over");
	if (state.status.s !== "selectpiece" && state.status.s !== "moveany")
		throw new Error("already moving: selectedPieceSteps has the moves");
	const st = state.status;

	const pieces = findTiles(state.board, (t) => t.piece?.color === st.turn);

	for (const piece of pieces) {
		const steps = stepsOf(state, piece.tile, piece.x, piece.y);
		for (const step of steps.moves) {
			if (steps.mode === "jump") jumpMoves[step.number] = step.from;
			else normalMoves[step.number] = step.from;
		}
	}

	const listed = (at: [number, number] | undefined, number: number) =>
		at ? [{ position: at, number }] : [];

	// a piece that can jump must jump
	const jumping = jumpMoves.flatMap(listed);
	if (jumping.length > 0) return jumping;
	return normalMoves.flatMap(listed);
}

function stepsOf(
	state: Checkers,
	tile: Square,
	x: number,
	y: number,
): {
	mode: "move" | "jump";
	moves: (Step & { take?: [number, number] })[];
} {
	const jumpMoves: (Step & { take: [number, number] })[] = [];
	const normalMoves: Step[] = [];

	const piece = tile.piece;
	if (!piece)
		throw new Error("no move directions for piece x: " + x + ", y: " + y);

	const directions: [number, number][] = [];
	if (piece.king || piece.color === "red") directions.push([1, -1], [1, 1]);
	if (piece.king || piece.color === "black")
		directions.push([-1, -1], [-1, 1]);

	for (const [dx, dy] of directions) {
		const [nx, ny] = [x + dx, y + dy];
		const next = tileAt(state.board, nx, ny);
		if (!next) continue; // off the board
		if (!next.piece) {
			normalMoves.push({
				number: piece.number,
				from: [x, y],
				to: [nx, ny],
				direction: [dx, dy],
			});
			continue;
		}
		if (next.piece.color === piece.color) continue; // cannot jump same-color piece

		const [jx, jy] = [nx + dx, ny + dy];
		const landing = tileAt(state.board, jx, jy);
		if (!landing) continue; // off the board
		if (landing.piece) continue; // cannot jump over piece to piece

		jumpMoves.push({
			number: piece.number,
			from: [x, y],
			to: [jx, jy],
			take: [nx, ny],
			direction: [dx, dy],
		});
	}

	if (jumpMoves.length > 0) return { mode: "jump", moves: jumpMoves };
	return { mode: "move", moves: normalMoves };
}

function selectedPieceSteps(
	state: Checkers,
): (Step & { take?: [number, number] })[] {
	if (state.status.s === "winner") throw new Error("Game already over");
	if (state.status.s === "selectpiece") throw new Error("not moving yet");
	const st = state.status;

	const piece = findTiles(
		state.board,
		(t) => t.piece?.number === st.piece && t.piece?.color === st.turn,
	)[0];
	if (!piece) throw new Error("Could not find selected piece");

	const steps = stepsOf(state, piece.tile, piece.x, piece.y);

	if (steps.mode === "jump") return steps.moves;
	// a piece that just jumped goes on only by jumping
	if (state.status.s === "jump") return [];
	return steps.moves;
}

/** Marks the tiles the player to move can pick (pieces, or a selected piece's moves). */
export function updateOverlay(state: Checkers): void {
	forEachTile(state.board, (tile) => {
		tile.overlay = undefined;
	});

	if (state.status.s === "selectpiece" || state.status.s === "moveany") {
		for (const movable of movablePieces(state)) {
			const square = tileAt(state.board, ...movable.position);
			if (!square?.piece) throw new Error("bad movable piece");
			square.overlay = { type: "select" };
		}
	}

	if (state.status.s === "moveany" || state.status.s === "jump") {
		for (const step of selectedPieceSteps(state)) {
			const target = tileAt(state.board, ...step.to);
			if (!target || target.piece) throw new Error("bad step target");
			target.overlay = {
				type: "move",
				direction: directionName(step.direction),
			};

			if (step.take) {
				const taken = tileAt(state.board, ...step.take);
				if (!taken?.piece) throw new Error("bad taken piece");
				taken.overlay = { type: "ghost" };
			}

			const selected = tileAt(state.board, ...step.from);
			if (!selected?.piece) throw new Error("bad selected piece");
			selected.overlay = { type: "selpiece" };
		}
	}
}

function movesOf(state: Checkers): Move<Checkers>[] {
	if (state.status.s === "winner") {
		return []; // the game is over
	}

	if (state.status.s === "selectpiece") {
		const st = state.status;

		return movablePieces(state).map((movable) => ({
			button: tileset.interaction.pieces[movable.number]!, // pieces are numbered 0 to 11
			player: state.players[st.turn],
			apply: (state) => {
				state.status = {
					s: "moveany",
					turn: st.turn,
					piece: movable.number,
				};
				updateOverlay(state);
				return state;
			},
		}));
	}

	const moves: Move<Checkers>[] = [];
	const st = state.status;

	for (const move of selectedPieceSteps(state)) {
		moves.push({
			button: tileset.interaction.arrows[directionName(move.direction)],
			player: state.players[st.turn],
			apply: (state) => {
				const from = tileAt(state.board, ...move.from)!;
				const to = tileAt(state.board, ...move.to)!;
				to.piece = from.piece;
				from.piece = undefined;

				if (move.take) {
					tileAt(state.board, ...move.take)!.piece = undefined;
					const left = findTiles(
						state.board,
						(t) =>
							t.piece !== undefined && t.piece.color !== st.turn,
					);
					if (left.length === 0) {
						state.status = {
							s: "winner",
							winner: state.players[st.turn],
							reason: "Captured every piece",
						};
						updateOverlay(state);
						return state;
					}
				}

				const kingSide = { red: 7, black: 0 };
				const makeKing =
					!to.piece!.king && move.to[0] === kingSide[to.piece!.color];

				if (makeKing) to.piece!.king = true;

				// a jump goes on with the same piece while it can jump again; a step, a
				// new king or a jump with no jump after it ends the turn
				state.status = {
					s: "jump",
					turn: st.turn,
					piece: st.piece,
				};
				if (
					!move.take ||
					makeKing ||
					selectedPieceSteps(state).length === 0
				) {
					state.status = {
						s: "selectpiece",
						turn: st.turn === "red" ? "black" : "red",
					};
				}

				updateOverlay(state);
				return state;
			},
		});
	}

	// before moving, another piece can be picked instead
	if (state.status.s === "moveany") {
		const selected = state.status.piece;
		moves.push(
			...movablePieces(state)
				.filter((movable) => movable.number !== selected)
				.map((movable): Move<Checkers> => ({
					button: tileset.interaction.pieces[movable.number]!, // numbered 0 to 11
					player: state.players[st.turn],
					apply: (state) => {
						state.status = {
							s: "moveany",
							turn: st.turn,
							piece: movable.number,
						};
						updateOverlay(state);
						return state;
					},
				})),
		);
	}

	return moves;
}

function directionName(direction: [number, number]): "ul" | "ur" | "dl" | "dr" {
	if (direction[0] === -1) {
		if (direction[1] === -1) return "ul";
		return "dl";
	}
	if (direction[1] === -1) return "ur";
	return "dr";
}

export const checkersRules: BoardRules<Checkers> = {
	setup(players) {
		const none = {};
		const r = (n: number): Partial<Square> => ({
			piece: { color: "red", number: n, king: false },
		});
		const b = (n: number): Partial<Square> => ({
			piece: { color: "black", number: n, king: false },
		});
		const [A, B] = [10, 11];
		const checkerPieces: Partial<Square>[][] = [
			[none, r(0), none, none, none, b(0), none, b(1)],
			[r(1), none, r(2), none, none, none, b(2), none],
			[none, r(3), none, none, none, b(3), none, b(4)],
			[r(4), none, r(5), none, none, none, b(5), none],
			[none, r(6), none, none, none, b(6), none, b(7)],
			[r(7), none, r(8), none, none, none, b(8), none],
			[none, r(9), none, none, none, b(9), none, b(A)],
			[r(A), none, r(B), none, none, none, b(B), none],
		];

		const initialState: Checkers = {
			board: createGrid<Square>(8, 8, (x, y) => {
				const base: Square =
					x % 2 !== y % 2 ? { bg: "black" } : { bg: "white" };
				Object.assign(base, checkerPieces[y]![x]); // checkerPieces is 8 by 8
				return base;
			}),
			// setup is given the two players
			players: { red: players[0]!, black: players[1]! },
			status: { s: "selectpiece", turn: "red" },
		};

		updateOverlay(initialState);
		return initialState;
	},
	render(state) {
		const status = state.status;
		const statusLine =
			status.s === "winner"
				? resultLine(status.winner.id, status.reason)
				: `<@${state.players[status.turn].id}>'s turn (${
						tileset[status.turn].blank
					})`;
		const drawn = drawGrid(state.board, (tile) => {
			if (tile.overlay) {
				if (tile.overlay.type === "move")
					return tileset.board.arrows[tile.overlay.direction];
				if (tile.overlay.type === "selpiece")
					return tileset[tile.piece!.color].selected;
				if (tile.overlay.type === "ghost")
					return tileset[tile.piece!.color].ghost;
				if (tile.overlay.type === "select")
					// pieces are numbered 0 to 11
					return tileset[tile.piece!.color].pieces[
						tile.piece!.number
					]!;
				assertNever(tile.overlay);
			}
			if (tile.piece)
				return tileset[tile.piece.color][
					tile.piece.king ? "king" : "blank"
				];
			return tileset.board[tile.bg];
		});

		return `**Checkers**
=== ${statusLine} ===
${drawn}
=== ${statusLine} ===`;
	},
	moves: movesOf,
	isOver(state) {
		return state.status.s === "winner";
	},
};
