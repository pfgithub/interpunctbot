// Infinite tic tac toe: three in a row on an endless board; you play in the 3×3 area around
// the last move, and your move becomes the centre of the next one.

import { playersLine, resultLine, turnLine } from "../shared/game-over";
import { boardText } from "../shared/board-view";
import { GAME_KINDS } from "../shared/kinds";
import {
	element,
	fixedText,
	type Catalog,
	type Text,
} from "../../../framework";
import { drawGrid, inARow, createGrid, range } from "../shared/grid";
import { ownGet } from "../../../../lib/safekeys";
import {
	GAVE_UP_REASON,
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	answerPrivately,
	markOf,
	buttonNameCodec,
	refuse,
	type Game,
	type GameUpdate,
	otherMark,
} from "../shared/game";
import {
	declarativeBoard,
	type BoardButton,
	type DeclarativeBoard,
} from "../shared/declarative-board";
import {
	REMATCH,
	joining,
	notInGame,
	over,
	seatOf,
	stagePress,
	stageView,
	turnOf,
	type Joining,
	type SharedLobby,
	type Stage,
	overStage,
} from "../shared/lobby";
import { buttonName } from "../shared/button-names";
import { drawn } from "../shared/text";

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
			/** `gaveUp`: the other player gave up */
			over?: { winner: Mark | "Tie"; reason: string; gaveUp?: true };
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
	s.turn = otherMark(s.turn);
}

export const infiniteTicTacToeLobby: SharedLobby<InfiniteTicTacToeState> = {
	title: (t) => t.games.infiniteTicTacToe.title,
	goal: (t) => t.games.infiniteTicTacToe.goal,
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
function heading(t: Catalog, state: Playing): Text {
	const { X, O } = state.players;
	if (!state.over)
		return turnLine(t, state.players[state.turn], drawn(state.turn));
	return resultLine(
		t,
		state.over.winner === "Tie"
			? undefined
			: state.players[state.over.winner],
		state.over.reason,
		[X, O],
	);
}

/** A mark's button colour. */
const MARK_STYLE = { X: "accept", O: "deny" } as const;

function build(
	state: Playing,
	t: Catalog,
): DeclarativeBoard<InfiniteTicTacToeState> {
	const size = 11;
	const mid = 5;
	const shown = createGrid(size, size, (x, y): keyof typeof SHOWN => {
		const tile = markAt(state, x - mid, y - mid);
		if (tile) return tile;
		return Math.abs(x - mid) <= 1 && Math.abs(y - mid) <= 1 ? "C" : "none";
	});
	const { X, O } = state.players;
	return {
		content: boardText(
			t,
			{
				title: infiniteTicTacToeLobby.title(t),
				status: heading(t, state),
				board: drawn(drawGrid(shown, (tile) => SHOWN[tile])),
				players: playersLine(t, [
					{ mark: drawn("X"), id: X },
					{ mark: drawn("O"), id: O },
				]),
				hint: t.games.infiniteTicTacToe.hint,
			},
			stageOf(state),
		),
		rows: [
			...range(-2, 2, (y) =>
				range(-2, 2, (x): BoardButton<InfiniteTicTacToeState> => {
					const tile = markAt(state, x, y);
					return {
						label: fixedText(tile ?? "​"),
						style: tile ? MARK_STYLE[tile] : "secondary",
						disabled:
							Math.abs(x) === 2 ||
							Math.abs(y) === 2 ||
							state.over !== undefined,
						name: buttonName("TILE", x, y),
						press(ctx) {
							if (state.over) return over(ctx.t);
							const notYours = turnOf<InfiniteTicTacToeState>(
								ctx.t,
								[state.players.X, state.players.O],
								state.players[state.turn],
								ctx.user.id,
							);
							if (notYours) return notYours;
							if (markAt(state, x, y) != null)
								return refuse(
									ctx.t.games.infiniteTicTacToe.cantPlayThere,
								);
							place(state, x, y);
							return { state };
						},
					};
				}),
			),
			...(state.over
				? []
				: [
						[
							{
								name: "give_up",
								label: t.games.shared.giveUp,
								style: "deny",
								press: (ctx) =>
									giveUp(ctx.t, state, ctx.user.id),
							} satisfies BoardButton<InfiniteTicTacToeState>,
						],
					]),
			...(state.over && !state.rematch
				? [
						[
							{
								...REMATCH,
								label: t.games.shared.rematch,
								// stagePress answers it, before the board's own presses
								press: (ctx) => over(ctx.t),
							} satisfies BoardButton<InfiniteTicTacToeState>,
						],
					]
				: []),
		],
	};
}

/** Give Up, by either player at any time: the other one wins. */
function giveUp(
	t: Catalog,
	state: Playing,
	by: string,
): GameUpdate<InfiniteTicTacToeState> {
	const mark = markOf(state.players, by);
	if (!mark) return notInGame(t, [state.players.X, state.players.O]);
	state.over = {
		winner: otherMark(mark),
		reason: GAVE_UP_REASON,
		gaveUp: true,
	};
	return { state };
}

const playing = declarativeBoard(build);
/** the lobby's buttons as lobbies posted before the shared lobby named them */
const OLD_NAMES = new Map([
	["JOIN", "join"],
	["CANCEL", "end"],
	["RULES", "rules"],
]);

export const infiniteTicTacToe: Game<InfiniteTicTacToeState> = element({
	kind: GAME_KINDS.infinitetictactoe,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	// the game is posted for everyone: in the server's language
	render(state, ctx) {
		// stageView draws both
		if (state.kind === "joining" || state.kind === "canceled")
			return stageView(
				ctx.guildT,
				infiniteTicTacToeLobby,
				stageOf(state),
			)!;
		return playing.render(state, ctx);
	},
	async update(
		state,
		pressed,
		ctx,
	): Promise<GameUpdate<InfiniteTicTacToeState>> {
		const name = OLD_NAMES.get(pressed) ?? pressed;
		if (name === "rules")
			return answerPrivately(ctx.t.games.infiniteTicTacToe.rules);
		const shared = await stagePress(ctx, {
			game: infiniteTicTacToe,
			lobby: infiniteTicTacToeLobby,
			state,
			stage: stageOf(state),
			name,
		});
		if (shared) return shared;
		if (state.kind !== "playing") return over(ctx.t);
		return await playing.update(state, name, ctx);
	},
});

function stageOf(state: InfiniteTicTacToeState): Stage<InfiniteTicTacToeState> {
	if (state.kind === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.kind === "canceled") return { is: "canceled", by: state.by };
	if (!state.over) return { is: "playing" };
	return overStage(state, [state.players.X, state.players.O]);
}
