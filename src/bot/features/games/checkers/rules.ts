import * as g from "../shared/board";
import { assertNever } from "../../../../lib/assert-never";
import { emoji } from "../../../framework";

// A player with pieces left but no legal move gets no buttons: the game has no tie or
// no-move loss rule, so only Give Up ends it.

type Color = "red" | "black";

type Piece = {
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
	board: g.Board<Piece>;
	players: { red: g.Player; black: g.Player };
	status:
		/// Pick which piece to move with
		| { s: "selectpiece"; turn: Color }
		/// Move or jump with the selected piece. Allows back button.
		| { s: "moveany"; turn: Color; piece: number }
		/// Move or jump with the selected piece. Back button not allowed.
		| { s: "jump"; turn: Color; piece: number }
		| { s: "winner"; winner: g.Player; reason: string; gaveUp?: true }
		| { s: "tie"; reason: string };
};

export const tileset = g.makeTileset({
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
		back: "↩️",
	},
});

type MoveType = {
	number: number;
	from: [number, number];
	to: [number, number];
	direction: [number, number];
};

// it is required to get available moves for all pieces in normal:
// - pieces with no available moves should not get the number overlay
// - it has to be decided whether a jump move must be made
// - extrainfo should have some message like "Since a piece is available to take, you must jump"
function getMovablePieces(
	state: Checkers,
): { position: [number, number]; number: number }[] {
	const jumpMoves = new Array<[number, number] | undefined>(12).fill(
		undefined,
	);
	const normalMoves = new Array<[number, number] | undefined>(12).fill(
		undefined,
	);

	if (state.status.s === "winner" || state.status.s === "tie")
		throw new Error("Game already over");
	if (state.status.s !== "selectpiece" && state.status.s !== "moveany")
		throw new Error(
			"already moving. getAvailableMoves must be used instead",
		);
	const st = state.status;

	const pieces = g.boardFilter(
		state.board,
		(t) => t.piece?.color === st.turn,
	);

	for (const piece of pieces) {
		const moveDirections = getMoveDirectionsForPiece(
			state,
			piece.tile,
			piece.x,
			piece.y,
		);
		for (const mvdir of moveDirections.moves) {
			if (moveDirections.mode === "jump")
				jumpMoves[mvdir.number] = mvdir.from;
			else normalMoves[mvdir.number] = mvdir.from;
		}
	}

	const movelistmap = (jm: [number, number] | undefined, i: number) =>
		jm ? [{ position: jm, number: i }] : [];

	// a piece that can jump must jump
	const mlmJumpMoves = jumpMoves.flatMap(movelistmap);
	if (mlmJumpMoves.length > 0) return mlmJumpMoves;
	return normalMoves.flatMap(movelistmap);
}

function getMoveDirectionsForPiece(
	state: Checkers,
	tile: Piece,
	x: number,
	y: number,
): {
	mode: "move" | "jump";
	moves: (MoveType & { take?: [number, number] })[];
} {
	const jumpMoves: (MoveType & { take: [number, number] })[] = [];
	const normalMoves: MoveType[] = [];

	const pcdat = tile.piece!;
	if (!pcdat)
		throw new Error("no move directions for piece x: " + x + ", y: " + y);

	const possibledirs: [number, number][] = [];
	if (pcdat.king || pcdat.color === "red") possibledirs.push([1, -1], [1, 1]);
	if (pcdat.king || pcdat.color === "black")
		possibledirs.push([-1, -1], [-1, 1]);

	for (const [dx, dy] of possibledirs) {
		const [nx, ny] = [x + dx, y + dy];
		const moveto = g.boardGet(state.board, nx, ny);
		if (!moveto) continue; // off screen
		if (!moveto.piece) {
			normalMoves.push({
				number: pcdat.number,
				from: [x, y],
				to: [nx, ny],
				direction: [dx, dy],
			});
			continue;
		}
		if (moveto.piece.color === pcdat.color) continue; // cannot jump same-color piece

		const [fx, fy] = [nx + dx, ny + dy];
		const jumpto = g.boardGet(state.board, fx, fy);
		if (!jumpto) continue; // off screen
		if (jumpto.piece) continue; // cannot jump over piece to piece

		jumpMoves.push({
			number: pcdat.number,
			from: [x, y],
			to: [fx, fy],
			take: [nx, ny],
			direction: [dx, dy],
		});
	}

	if (jumpMoves.length > 0) return { mode: "jump", moves: jumpMoves };
	return { mode: "move", moves: normalMoves };
}

function getAvailableMoves(
	state: Checkers,
): (MoveType & { take?: [number, number] })[] {
	if (state.status.s === "winner" || state.status.s === "tie")
		throw new Error("Game already over");
	if (state.status.s === "selectpiece") throw new Error("not moving yet");
	const st = state.status;

	const piece = g.boardFilter(
		state.board,
		(t) => t.piece?.number === st.piece && t.piece?.color === st.turn,
	)[0];
	if (!piece) throw new Error("Could not find selected piece");

	const moveDirections = getMoveDirectionsForPiece(
		state,
		piece.tile,
		piece.x,
		piece.y,
	);

	if (moveDirections.mode === "jump") return moveDirections.moves;
	if (state.status.s === "jump") return []; // no jump moves available for this piece.
	return moveDirections.moves;
}

/** Marks the tiles the player to move can pick (pieces, or a selected piece's moves). */
export function updateOverlay(state: Checkers): void {
	g.boardForEach(state.board, (tile) => {
		tile.overlay = undefined;
	});

	if (state.status.s === "selectpiece" || state.status.s === "moveany") {
		const movablePieces = getMovablePieces(state);
		for (const avpc of movablePieces) {
			// set overlay icon
			const pc = g.boardGet(state.board, ...avpc.position);
			if (!pc || !pc.piece) throw new Error("bad movable piece");
			pc.overlay = { type: "select" };
		}
	}

	if (state.status.s === "moveany" || state.status.s === "jump") {
		const moveDirs = getAvailableMoves(state);
		for (const moveDir of moveDirs) {
			// set dir icon
			const mvpc = g.boardGet(state.board, ...moveDir.to);
			if (!mvpc || mvpc.piece) throw new Error("bad movedir tile");
			mvpc.overlay = {
				type: "move",
				direction: directionToDirectionString(moveDir.direction),
			};

			if (moveDir.take) {
				const takepce = g.boardGet(state.board, ...moveDir.take);
				if (!takepce || !takepce.piece) throw new Error("bad takepce");
				takepce.overlay = { type: "ghost" };
			}

			const selxtdpc = g.boardGet(state.board, ...moveDir.from);
			if (!selxtdpc || !selxtdpc.piece)
				throw new Error("bad movedir current");
			selxtdpc.overlay = { type: "selpiece" };
		}
	}
}

function getMoves(state: Checkers): g.MoveSet<Checkers> {
	if (state.status.s === "winner" || state.status.s === "tie") {
		return []; // the game is over
	}

	if (state.status.s === "selectpiece") {
		const st = state.status;

		const movablePieces = getMovablePieces(state);
		return movablePieces.map((pc) => ({
			button: tileset.tiles.interaction.pieces[pc.number]!, // pieces are numbered 0 to 11
			player: state.players[st.turn],
			apply: (state) => {
				state.status = {
					s: "moveany",
					turn: st.turn,
					piece: pc.number,
				};
				updateOverlay(state);
				return state;
			},
		}));
	}

	const resMoves: g.MoveSet<Checkers> = [];
	const st = state.status;

	const availableMoves = getAvailableMoves(state);
	for (const move of availableMoves) {
		resMoves.push({
			button: tileset.tiles.interaction.arrows[
				directionToDirectionString(move.direction)
			],
			player: state.players[st.turn],
			apply: (state) => {
				const from = g.boardGet(state.board, ...move.from)!;
				const to = g.boardGet(state.board, ...move.to)!;
				to.piece = from.piece;
				from.piece = undefined;

				// TODO: show a ghost overlay?
				if (move.take) {
					g.boardGet(state.board, ...move.take)!.piece = undefined;
					// prettier-ignore
					if(g.boardFilter(state.board, t => t.piece ? t.piece.color !== st.turn : false).length === 0) {
					    state.status = {s: "winner", winner: state.players[st.turn], reason: "Captured every piece"};
					    updateOverlay(state);
					    return state;
					}
				}

				const kingSide = { red: 7, black: 0 };
				const makeKing =
					!to.piece!.king && move.to[0] === kingSide[to.piece!.color];

				if (makeKing) to.piece!.king = true;

				// ==: Jump (for getAvailableMoves call)
				state.status = {
					s: "jump",
					turn: st.turn,
					piece: st.piece,
				};
				// : Check if the current player should continue or if next turn.
				if (
					// ==: If this move did not jump, next turn
					!move.take ||
					// ==: If this move created a king, next turn
					makeKing ||
					// ==: If there are no moves available, next turn
					getAvailableMoves(state).length === 0
				) {
					// ==: Next turn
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

	// allow going back to selectpiece on moveany
	if (state.status.s === "moveany") {
		resMoves.push({
			button: tileset.tiles.interaction.back,
			player: state.players[st.turn],
			apply: (state) => {
				state.status = {
					s: "selectpiece",
					turn: st.turn,
				};
				updateOverlay(state);
				return state;
			},
		});

		const movablePieces = getMovablePieces(state);
		const curpiece = state.status.piece;
		resMoves.push(
			...movablePieces
				.filter((mp) => mp.number !== curpiece)
				.map((pc): g.Move<Checkers> => ({
					button: tileset.tiles.interaction.pieces[pc.number]!, // numbered 0 to 11
					player: state.players[st.turn],
					apply: (state) => {
						state.status = {
							s: "moveany",
							turn: st.turn,
							piece: pc.number,
						};
						updateOverlay(state);
						return state;
					},
				})),
		);
	}
	// there is no option to preemtively end your turn if you are forced to jump. you must follow the full jump chain (any of your choosing)

	return resMoves;
}

function directionToDirectionString(
	direction: [number, number],
): "ul" | "ur" | "dl" | "dr" {
	if (direction[0] === -1) {
		if (direction[1] === -1) return "ul";
		return "dl";
	}
	if (direction[1] === -1) return "ur";
	return "dr";
}

export const checkersRules = g.makeRules<Checkers>({
	setup(players) {
		const u___ = {};
		const r = (n: number): Partial<Piece> => ({
			piece: { color: "red", number: n, king: false },
		});
		const b = (n: number): Partial<Piece> => ({
			piece: { color: "black", number: n, king: false },
		});
		const [A, B] = [10, 11, 12];
		const checkerPieces: Partial<Piece>[][] = [
			[u___, r(0), u___, u___, u___, b(0), u___, b(1)],
			[r(1), u___, r(2), u___, u___, u___, b(2), u___],
			[u___, r(3), u___, u___, u___, b(3), u___, b(4)],
			[r(4), u___, r(5), u___, u___, u___, b(5), u___],
			[u___, r(6), u___, u___, u___, b(6), u___, b(7)],
			[r(7), u___, r(8), u___, u___, u___, b(8), u___],
			[u___, r(9), u___, u___, u___, b(9), u___, b(A)],
			[r(A), u___, r(B), u___, u___, u___, b(B), u___],
		];

		const initialState: Checkers = {
			board: g.makeBoard<Piece>(8, 8, (x, y) => {
				const base: Piece =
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
		const mode = state.status;
		const status1 =
			mode.s === "selectpiece"
				? `<@${state.players[mode.turn].id}>'s turn (${
						tileset.tiles[mode.turn].blank
					})`
				: mode.s === "moveany"
					? `<@${state.players[mode.turn].id}>'s turn (${
							tileset.tiles[mode.turn].blank
						})`
					: mode.s === "jump"
						? `<@${state.players[mode.turn].id}>'s turn (${
								tileset.tiles[mode.turn].blank
							})`
						: mode.s === "winner"
							? `<@${mode.winner.id}> won! (${mode.reason})`
							: mode.s === "tie"
								? `Tie!`
								: assertNever(mode);
		const boardRender = g.boardRender(state.board, (tile) => {
			if (tile.overlay) {
				if (tile.overlay.type === "move")
					return tileset.tiles.board.arrows[tile.overlay.direction];
				if (tile.overlay.type === "selpiece")
					return tileset.tiles[tile.piece!.color].selected;
				if (tile.overlay.type === "ghost")
					return tileset.tiles[tile.piece!.color].ghost;
				if (tile.overlay.type === "select")
					// pieces are numbered 0 to 11
					return tileset.tiles[tile.piece!.color].pieces[
						tile.piece!.number
					]!;
				assertNever(tile.overlay);
			}
			if (tile.piece) {
				if (tile.piece.king) {
					return tileset.tiles[tile.piece.color].king;
				} else {
					return tileset.tiles[tile.piece.color].blank;
				}
			}
			return tileset.tiles.board[tile.bg];
		});

		return [
			`**Checkers**
=== ${status1} ===
${boardRender}
=== ${status1} ===`,
		];
	},
	getMoves(state) {
		return getMoves(state);
	},
	checkGameOver(state) {
		return state.status.s === "winner" || state.status.s === "tie";
	},
});
