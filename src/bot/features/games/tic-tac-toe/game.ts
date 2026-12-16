// Tic tac toe: two players, three in a row wins.

import { playersLine, resultLine, turnLine } from "../shared/game-over";
import { boardMessage } from "../shared/board-view";
import { GAME_KINDS } from "../shared/kinds";
import { element } from "../../../framework";
import {
	type Game,
	GAVE_UP_REASON,
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	buttonNameCodec,
	refuse,
	type GameUpdate,
	unsupported,
	markOf,
	otherMark,
} from "../shared/game";
import { inARow } from "../shared/grid";
import { gameButton, giveUpButton } from "../shared/buttons";
import {
	joining,
	over,
	seatOf,
	stagePress,
	stageView,
	turnOf,
	type Joining,
	type Lobby,
	type Stage,
	overStage,
} from "../shared/lobby";
import { buttonName, pairOf } from "../shared/button-names";

/** A tile's button: "T,<x>,<y>" on the 3 by 3 grid. */
const TILE = "T";

type Tile = " " | "O" | "X";
type Grid = Tile[][];

export type TicTacToeState =
	| ({ mode: "joining" } & Joining)
	| {
			mode: "playing" | "won";
			board: { grid: Grid };
			player: "O" | "X";
			players: { O: string; X: string };
			win?: {
				player: "X" | "O" | "Tie";
				reason: string;
				/** the other player gave up */
				gaveUp?: true;
			};
			/** a rematch was posted */
			rematch?: true;
	  }
	| { mode: "canceled"; initiator: string; by?: string };
type Started = Extract<TicTacToeState, { mode: "playing" | "won" }>;

/** Whether the tile just placed at (x, y) makes three in a row. */
function threeInARow(grid: Grid, placedX: number, placedY: number): boolean {
	const tile = grid[placedY]![placedX]!; // the tile just placed
	if (tile === " ") throw new Error("threeInARow: an empty tile");
	return inARow(
		(x, y) => grid[y]?.[x],
		[placedX, placedY],
		3,
		(t) => t === tile,
	);
}

const full = (grid: Grid) => grid.every((l) => l.every((t) => t !== " "));
const TILE_STYLE = { " ": "secondary", X: "primary", O: "accept" } as const;

export const ticTacToeLobby: Lobby<TicTacToeState> = {
	title: "Tic Tac Toe",
	goal: "Get three in a row.",
	open: (seat) => ({
		mode: "joining",
		...joining(seat),
	}),
	begin: (host, guest) => ({
		mode: "playing",
		board: {
			grid: [
				[" ", " ", " "],
				[" ", " ", " "],
				[" ", " ", " "],
			],
		},
		player: "X",
		players: { X: host, O: guest },
	}),
	canceled: (seat, by) => ({ mode: "canceled", initiator: seat.host, by }),
};

export const ticTacToe: Game<TicTacToeState> = element({
	kind: GAME_KINDS.tictactoe,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	render(state) {
		const stage = stageOf(state);
		// stageView draws both
		if (state.mode === "joining" || state.mode === "canceled")
			return stageView(ticTacToeLobby, stage)!;
		const playing = state.mode === "playing";
		const rows = [
			...state.board.grid.map((row, y) =>
				row.map((tile, x) =>
					gameButton(buttonName(TILE, x, y), tile, TILE_STYLE[tile], {
						// the board stays, but nobody can play on it once it's over
						...(!playing && { disabled: true }),
					}),
				),
			),
			...(playing ? [[giveUpButton()]] : []),
		];
		return boardMessage(
			{
				title: ticTacToeLobby.title,
				status: statusLine(state),
				players: playersLine([
					{ mark: "X", id: state.players.X },
					{ mark: "O", id: state.players.O },
				]),
				hint: "Press an empty square to put your mark there.",
			},
			stage,
			rows,
		);
	},
	async update(state, name, ctx): Promise<GameUpdate<TicTacToeState>> {
		const shared = await stagePress(ctx, {
			game: ticTacToe,
			lobby: ticTacToeLobby,
			state,
			stage: stageOf(state),
			name,
		});
		if (shared) return shared;
		if (state.mode !== "playing") return over();
		// a player may give up at any time, on their turn or not (anyone else is told
		// they're not in the game, below)
		const gaveUpBy = markOf(state.players, ctx.user.id);
		if (name === "give_up" && gaveUpBy)
			return {
				state: {
					...state,
					mode: "won",
					win: {
						player: otherMark(gaveUpBy),
						reason: GAVE_UP_REASON,
						gaveUp: true,
					},
				},
			};
		const notYours = turnOf<TicTacToeState>(
			[state.players.X, state.players.O],
			state.players[state.player],
			ctx.user.id,
		);
		if (notYours) return notYours;
		const tile = pairOf(name, TILE);
		if (tile) {
			const [tx, ty] = tile;
			const row = state.board.grid[ty];
			if (row?.[tx] !== " ") return refuse("That square is taken.");
			row[tx] = state.player;
			if (threeInARow(state.board.grid, tx, ty))
				return {
					state: {
						...state,
						mode: "won",
						win: { player: state.player, reason: "Three in a row" },
					},
				};
			if (full(state.board.grid))
				return {
					state: {
						...state,
						mode: "won",
						win: { player: "Tie", reason: "All spaces filled" },
					},
				};
			return { state: { ...state, player: otherMark(state.player) } };
		}
		return unsupported();
	},
});

/** The line above the board: whose turn it is, or how the game ended. */
function statusLine(state: Started): string {
	const { X, O } = state.players;
	if (state.mode === "playing")
		return turnLine(state.players[state.player], state.player);
	// a finished game stored without how it ended
	if (!state.win) return "This game is over.";
	return resultLine(
		state.win.player === "Tie"
			? undefined
			: state.players[state.win.player],
		state.win.reason,
		[X, O],
	);
}

function stageOf(state: TicTacToeState): Stage<TicTacToeState> {
	if (state.mode === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.mode === "canceled") return { is: "canceled", by: state.by };
	if (state.mode === "playing") return { is: "playing" };
	return overStage(state, [state.players.X, state.players.O]);
}
