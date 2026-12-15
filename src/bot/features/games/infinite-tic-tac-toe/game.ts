// Infinite tic tac toe: three in a row on an endless board; you play in the 3×3 area around
// the last move, and your move becomes the centre of the next one.

import { GAME_KINDS } from "../shared/kinds";
import { element } from "../../../framework";
import { boardRender, inARow, makeBoard } from "../shared/board";
import { ownGet } from "../../../../lib/safekeys";
import {
	GAME_USAGE,
	declarative,
	err,
	hidden,
	names,
	type BoardButton,
	type DeclarativeBoard,
	type Game,
	type GameUpdate,
} from "../shared/button-games";
import {
	canceledView,
	lobbyPress,
	lobbyView,
	rematch,
	type Lobby,
	joining,
	seatOf,
	type Joining,
} from "../shared/lobby";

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

const tileAt = (s: Playing, dx: number, dy: number): Mark | undefined =>
	ownGet(s.board, s.center[0] + dx + "|" + (s.center[1] + dy));
const setTile = (s: Playing, dx: number, dy: number, mark: Mark) => {
	s.board[s.center[0] + dx + "|" + (s.center[1] + dy)] = mark;
};

function range<T>(from: number, to: number, map: (v: number) => T): T[] {
	const out: T[] = [];
	for (let i = from; i <= to; i++) out.push(map(i));
	return out;
}

/** The tile pressed at (x, y) around the centre: the move, a win, a tie or the next turn. */
function place(s: Playing, x: number, y: number) {
	setTile(s, x, y, s.turn);
	s.center = [s.center[0] + x, s.center[1] + y];
	if (
		inARow(
			(dx, dy) => tileAt(s, dx, dy),
			[0, 0],
			3,
			(t) => t === s.turn,
		)
	) {
		s.over = { winner: s.turn, reason: "three in a row" };
		return;
	}
	const stuck = range(-1, 1, (xm) =>
		range(-1, 1, (ym) => tileAt(s, ym, xm) != null),
	)
		.flat()
		.every((t) => t);
	if (stuck) {
		s.over = { winner: "Tie", reason: "Can't move." };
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

function build(state: Playing): DeclarativeBoard<InfiniteTicTacToeState> {
	const size = 11;
	const mid = 5;
	const shown = makeBoard(size, size, (x, y) => {
		const tile = tileAt(state, x - mid, y - mid);
		if (tile == null && Math.abs(x - mid) <= 1 && Math.abs(y - mid) <= 1)
			return "C";
		return tile;
	});
	const heading = state.over
		? (state.over.winner === "Tie"
				? "Tie"
				: "Winner: <@" + state.players[state.over.winner] + ">") +
			" (" +
			state.over.reason +
			"). Players: X: <@" +
			state.players.X +
			">, O: <@" +
			state.players.O +
			">"
		: "<@" + state.players[state.turn] + ">'s turn (" + state.turn + ")";
	return {
		content:
			heading +
			"\n" +
			boardRender(shown, (tile) =>
				tile === "X"
					? "❎"
					: tile === "O"
						? "🅾️"
						: tile === "C"
							? "⬜"
							: "⬛",
			),
		rows: [
			...range(-2, 2, (y) =>
				range(-2, 2, (x): BoardButton<InfiniteTicTacToeState> => {
					const tile = tileAt(state, x, y);
					return {
						label: tile ?? "​",
						style:
							tile === "X"
								? "accept"
								: tile === "O"
									? "deny"
									: "secondary",
						disabled: Math.abs(x) === 2 || Math.abs(y) === 2,
						name: "TILE," + x + "," + y,
						press(ctx) {
							if (state.over) return err("The game is over.");
							if (ctx.user.id !== state.players[state.turn])
								return err("It's not your turn.");
							if (tileAt(state, x, y) != null)
								return err("You can't play on that tile.");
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
								label: "Rematch",
								style: "primary",
								name: "rematch",
								press: (ctx) =>
									rematch(ctx, {
										game: infiniteTicTacToe,
										lobby: infiniteTicTacToeLobby,
										players: [
											state.players.X,
											state.players.O,
										],
										pressed: { ...state, rematch: true },
									}),
							} satisfies BoardButton<InfiniteTicTacToeState>,
						],
					]
				: []),
		],
	};
}

const playing = declarative(build);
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
	usageKey: GAME_USAGE,
	...names,
	render(state) {
		if (state.kind === "joining")
			return lobbyView(infiniteTicTacToeLobby, seatOf(state));
		if (state.kind === "canceled")
			return canceledView(infiniteTicTacToeLobby, state.by);
		return playing.render(state);
	},
	async update(
		state,
		pressed,
		ctx,
	): Promise<GameUpdate<InfiniteTicTacToeState>> {
		const name = OLD_NAMES.get(pressed) ?? pressed;
		if (name === "rules") return hidden(RULES);
		if (state.kind === "joining")
			return (
				(await lobbyPress(ctx, {
					game: infiniteTicTacToe,
					lobby: infiniteTicTacToeLobby,
					state,
					seat: seatOf(state),
					name,
				})) ?? err("Error! Unsupported " + name)
			);
		if (state.kind === "canceled") return err("This game was not started.");
		return await playing.update(state, name, ctx);
	},
});
