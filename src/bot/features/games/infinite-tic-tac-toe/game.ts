// Infinite tic tac toe: three in a row on an endless board; you play in the 3×3 area around
// the last move, and your move becomes the centre of the next one.

import { gameOverLine } from "../shared/game-over";
import { GAME_KINDS } from "../shared/kinds";
import { element } from "../../../framework";
import { drawGrid, inARow, createGrid, range } from "../shared/grid";
import { ownGet } from "../../../../lib/safekeys";
import {
	GAME_USAGE_KEY,
	answerPrivately,
	buttonNameCodec,
	refuse,
	type Game,
	type GameUpdate,
} from "../shared/game";
import {
	declarativeBoard,
	type BoardButton,
	type DeclarativeBoard,
} from "../shared/declarative-board";
import {
	REMATCH,
	joining,
	over,
	seatOf,
	stagePress,
	stageView,
	turnOf,
	type Joining,
	type Lobby,
	type Stage,
} from "../shared/lobby";
import { buttonName } from "../shared/button-names";

type Mark = "X" | "O";
/** "x|y" → the mark there */
type InfiniteBoard = { [key: string]: Mark | undefined };

export type InfiniteTicTacToeState =
	| ({ kind: "joining" } & Joining)
	| { kind: "canceled"; by?: string }
	| {
			kind: "playing";
			board: InfiniteBoard;
			center: [number, number];
			turn: Mark;
			players: { X: string; O: string };
			over?: { winner: Mark | "Tie"; reason: string };
			/** a rematch was posted */
			rematch?: true;
	  };
type Playing = Extract<InfiniteTicTacToeState, { kind: "playing" }>;

const markAt = (s: Playing, dx: number, dy: number): Mark | undefined =>
	ownGet(s.board, s.center[0] + dx + "|" + (s.center[1] + dy));
const setMark = (s: Playing, dx: number, dy: number, mark: Mark) => {
	s.board[s.center[0] + dx + "|" + (s.center[1] + dy)] = mark;
};

/** The tile pressed at (x, y) around the centre: the move, a win, a tie or the next turn. */
function place(s: Playing, x: number, y: number) {
	setMark(s, x, y, s.turn);
	s.center = [s.center[0] + x, s.center[1] + y];
	if (
		inARow(
			(dx, dy) => markAt(s, dx, dy),
			[0, 0],
			3,
			(t) => t === s.turn,
		)
	) {
		s.over = { winner: s.turn, reason: "Three in a row" };
		return;
	}
	// every square around the new centre is taken
	const stuck = range(-1, 1, (dy) =>
		range(-1, 1, (dx) => markAt(s, dx, dy) !== undefined),
	)
		.flat()
		.every((taken) => taken);
	if (stuck) {
		s.over = { winner: "Tie", reason: "No moves left" };
		return;
	}
	s.turn = s.turn === "X" ? "O" : "X";
}

const RULES =
	"Try to get three in a row. The place you go becomes the center for next turn.";

export const infiniteTicTacToeLobby: Lobby<InfiniteTicTacToeState> = {
	title: "Infinite Tic Tac Toe",
	goal: "Get three in a row on a board without edges.",
	rules: true,
	open: (seat) => ({
		kind: "joining",
		...joining(seat),
	}),
	begin: (host, guest) => ({
		kind: "playing",
		board: {},
		center: [0, 0],
		turn: "X",
		players: { X: host, O: guest },
	}),
	canceled: (_, by) => ({ kind: "canceled", by }),
};

/** How the shown 11×11 area draws: the marks, the squares a move can go to (C), and the rest. */
const SHOWN = { X: "❎", O: "🅾️", C: "⬜", none: "⬛" } as const;

/** The line above the board: whose turn it is, or how the game ended. */
function heading(state: Playing): string {
	const { X, O } = state.players;
	if (!state.over)
		return `<@${state.players[state.turn]}>'s turn (${state.turn})`;
	return gameOverLine(
		state.over.winner === "Tie"
			? undefined
			: state.players[state.over.winner],
		state.over.reason,
		[
			{ mark: "X", id: X },
			{ mark: "O", id: O },
		],
	);
}

/** A mark's button colour. */
const MARK_STYLE = { X: "accept", O: "deny" } as const;

function build(state: Playing): DeclarativeBoard<InfiniteTicTacToeState> {
	const size = 11;
	const mid = 5;
	const shown = createGrid(size, size, (x, y): keyof typeof SHOWN => {
		const tile = markAt(state, x - mid, y - mid);
		if (tile) return tile;
		return Math.abs(x - mid) <= 1 && Math.abs(y - mid) <= 1 ? "C" : "none";
	});
	return {
		content: heading(state) + "\n" + drawGrid(shown, (tile) => SHOWN[tile]),
		rows: [
			...range(-2, 2, (y) =>
				range(-2, 2, (x): BoardButton<InfiniteTicTacToeState> => {
					const tile = markAt(state, x, y);
					return {
						label: tile ?? "​",
						style: tile ? MARK_STYLE[tile] : "secondary",
						disabled: Math.abs(x) === 2 || Math.abs(y) === 2,
						name: buttonName("TILE", x, y),
						press(ctx) {
							if (state.over) return over();
							const notYours = turnOf<InfiniteTicTacToeState>(
								[state.players.X, state.players.O],
								state.players[state.turn],
								ctx.user.id,
							);
							if (notYours) return notYours;
							if (markAt(state, x, y) != null)
								return refuse("You can't play on that tile.");
							place(state, x, y);
							return { state };
						},
					};
				}),
			),
			...(state.over && !state.rematch
				? [
						[
							{
								...REMATCH,
								// stagePress answers it, before the board's own presses
								press: () => over(),
							} satisfies BoardButton<InfiniteTicTacToeState>,
						],
					]
				: []),
		],
	};
}

const playing = declarativeBoard(build);
/** the lobby's buttons as lobbies posted before the shared lobby named them */
const OLD_NAMES = new Map([
	["JOIN", "join"],
	["CANCEL", "end"],
	["RULES", "rules"],
]);

export const infiniteTicTacToe: Game<InfiniteTicTacToeState> = element<
	InfiniteTicTacToeState,
	string
>({
	kind: GAME_KINDS.infinitetictactoe,
	usageKey: GAME_USAGE_KEY,
	...buttonNameCodec,
	render(state) {
		// stageView draws both
		if (state.kind === "joining" || state.kind === "canceled")
			return stageView(infiniteTicTacToeLobby, stageOf(state))!;
		return playing.render(state);
	},
	async update(
		state,
		pressed,
		ctx,
	): Promise<GameUpdate<InfiniteTicTacToeState>> {
		const name = OLD_NAMES.get(pressed) ?? pressed;
		if (name === "rules") return answerPrivately(RULES);
		const shared = await stagePress(ctx, {
			game: infiniteTicTacToe,
			lobby: infiniteTicTacToeLobby,
			state,
			stage: stageOf(state),
			name,
		});
		if (shared) return shared;
		if (state.kind !== "playing") return over();
		return await playing.update(state, name, ctx);
	},
});

function stageOf(state: InfiniteTicTacToeState): Stage<InfiniteTicTacToeState> {
	if (state.kind === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.kind === "canceled") return { is: "canceled", by: state.by };
	if (!state.over) return { is: "playing" };
	return {
		is: "over",
		players: [state.players.X, state.players.O],
		rematched: state.rematch === true,
		pressed: () => ({ ...state, rematch: true }),
	};
}
