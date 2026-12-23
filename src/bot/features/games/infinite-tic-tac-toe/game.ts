// Infinite tic tac toe: three in a row on an endless board; you play in the 3×3 area around
// the last move, and your move becomes the centre of the next one.

import { playersLine, resultLine, turnLine } from "../shared/game-over";
import { boardAccent, boardText } from "../shared/board-view";
import { GAME_KINDS } from "../shared/kinds";
import {
	element,
	fixedText,
	type Catalog,
	type Ctx,
	type Text,
} from "../../../framework";
import { drawGrid, inARow, createGrid, range } from "../shared/grid";
import { ownGet } from "../../../../lib/safekeys";
import {
	GIVE_UP,
	GAME_ACCENT,
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	OLD_RULES_BUTTON,
	giveUpMenu,
	markOfSeat,
	seatOfMark,
	buttonNameCodec,
	refuse,
	type Game,
	type GameUpdate,
	notDrawn,
	otherMark,
} from "../shared/game";
import {
	declarativeBoard,
	type BoardButton,
	type DeclarativeBoard,
} from "../shared/declarative-board";
import {
	canceledStage,
	finishedRows,
	forfeitPress,
	lobbyRules,
	joining,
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
	| { kind: "canceled"; by?: string; expired?: true; reposted?: string }
	| {
			kind: "playing";
			board: InfiniteBoard;
			center: [number, number];
			turn: Mark;
			players: { X: string; O: string };
			/** when the last move was made, or the game began (ms; unset in games stored before) */
			moved?: number;
			/** `gaveUp`: the other player gave up, or stopped playing */
			over?: { winner: Mark | "Tie"; reason: string; gaveUp?: true };
			/** a rematch was posted: the link to it (true: posted before links were kept) */
			rematch?: true | string;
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
	rules: (t) => t.games.infiniteTicTacToe.rules,
	open: (seat) => ({
		kind: "joining",
		...joining(seat),
	}),
	begin: (host, guest, ctx) => ({
		kind: "playing",
		moved: ctx.now(),
		board: {},
		center: [0, 0],
		turn: "X",
		players: { X: host, O: guest },
	}),
	canceled: (_, by) => ({ kind: "canceled", by }),
	expired: () => ({ kind: "canceled", expired: true }),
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
/** The bar's colour while it's each mark's move: its buttons' colour. */
const MARK_ACCENT = { X: GAME_ACCENT.green, O: GAME_ACCENT.red } as const;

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
	const stage = infiniteTicTacToeStage(state);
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
				...(state.moved !== undefined && { moved: state.moved }),
			},
			stage,
		),
		rows: [
			...range(-2, 2, (y) =>
				range(-2, 2, (x): BoardButton<InfiniteTicTacToeState> => {
					const tile = markAt(state, x, y);
					return {
						label: fixedText(tile ?? "​"),
						style: tile ? MARK_STYLE[tile] : "secondary",
						// the outer ring only shows the board; a taken square can't be played
						disabled:
							Math.abs(x) === 2 ||
							Math.abs(y) === 2 ||
							tile !== undefined ||
							state.over !== undefined,
						name: buttonName("TILE", x, y),
						async press(ctx) {
							if (state.over) return over(ctx.t);
							const notYours =
								await turnOf<InfiniteTicTacToeState>(
									ctx,
									turnsOf(state),
									ctx.user.id,
								);
							if (notYours) return notYours;
							state.moved = ctx.now();
							// disabled; a message posted before that drew it enabled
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
		],
		more: finishedRows(t, stage, state.over ? [] : [[giveUpMenu(t)]]),
		opts: {
			...boardAccent(
				{
					...(!state.over && { turnColor: MARK_ACCENT[state.turn] }),
					won:
						state.over !== undefined && state.over.winner !== "Tie",
				},
				stage,
			),
			rules: lobbyRules(t, infiniteTicTacToeLobby),
		},
	};
}

/** The players and whose turn it is, for Give Up and claiming the win. */
const turnsOf = (state: Playing) => ({
	kind: GAME_KINDS.infinitetictactoe,
	players: [state.players.X, state.players.O] as const,
	turn: state.players[state.turn],
	...(state.moved !== undefined && { moved: state.moved }),
});

/** Give Up (asked first) by either player at any time, or a claimed win: forfeitPress. */
async function giveUp(
	ctx: Ctx,
	state: Playing,
	name: string,
): Promise<GameUpdate<InfiniteTicTacToeState>> {
	const forfeited = await forfeitPress<InfiniteTicTacToeState>(ctx, name, {
		...turnsOf(state),
		seat: seatOfMark(state.turn),
		end(winner, reason) {
			state.over = {
				winner: markOfSeat(winner),
				reason,
				gaveUp: true,
			};
			return state;
		},
	});
	if (!forfeited) notDrawn(name);
	return forfeited;
}

const playing = declarativeBoard(build);
/** the lobby's buttons as lobbies posted before the shared lobby named them */
const OLD_NAMES = new Map([
	["JOIN", "join"],
	["CANCEL", "end"],
	["RULES", OLD_RULES_BUTTON],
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
				infiniteTicTacToeStage(state),
			)!;
		return playing.render(state, ctx);
	},
	async update(
		state,
		pressed,
		ctx,
	): Promise<GameUpdate<InfiniteTicTacToeState>> {
		const name = OLD_NAMES.get(pressed) ?? pressed;
		if (name === OLD_RULES_BUTTON) return { state };
		const shared = await stagePress(ctx, {
			game: infiniteTicTacToe,
			lobby: infiniteTicTacToeLobby,
			state,
			stage: infiniteTicTacToeStage(state),
			name,
		});
		if (shared) return shared;
		if (state.kind !== "playing") return over(ctx.t);
		// Give up in the ⋯ menu, and the confirmation's answers (forfeit.ts)
		if (
			name === "give_up" ||
			name === GIVE_UP.confirmed ||
			name === GIVE_UP.claim
		)
			return state.over ? over(ctx.t) : await giveUp(ctx, state, name);
		return await playing.update(state, name, ctx);
	},
});

export function infiniteTicTacToeStage(
	state: InfiniteTicTacToeState,
): Stage<InfiniteTicTacToeState> {
	if (state.kind === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.kind === "canceled") return canceledStage(state);
	if (!state.over) return { is: "playing" };
	return overStage(state, [state.players.X, state.players.O]);
}
