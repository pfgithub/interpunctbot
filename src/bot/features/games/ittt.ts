// Infinite tic tac toe: three in a row on an endless board; you play in the 3×3 area around
// the last move, and your move becomes the centre of the next one.

import { element } from "../../framework";
import { boardRender, newBoard } from "./shared/board";
import { ownGet } from "../../../lib/safekeys";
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
} from "./shared/button-games";
import {
	canceledView,
	lobbyPress,
	lobbyView,
	rematch,
	type Lobby,
} from "./shared/lobby";

type Mark = "X" | "O";
/** "x|y" → the mark there */
type InfiniteBoard = { [key: string]: Mark | undefined };

export type ITTTState =
	| { kind: "joining"; initiator: string; invited?: string }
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
type Playing = Extract<ITTTState, { kind: "playing" }>;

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
	const lines: [number, number][][] = [
		[
			[-2, -2],
			[-1, -1],
		],
		[
			[-1, -1],
			[1, 1],
		],
		[
			[1, 1],
			[2, 2],
		],
	];
	const mark = tileAt(s, 0, 0);
	for (const line of lines) {
		const won =
			line.every(([xm, ym]) => tileAt(s, xm, ym) === mark) ||
			line.every(([xm, ym]) => tileAt(s, xm, -ym) === mark) ||
			line.every(([xm]) => tileAt(s, xm, 0) === mark) ||
			line.every(([, ym]) => tileAt(s, 0, ym) === mark);
		if (won) {
			s.over = { winner: s.turn, reason: "three in a row" };
			return;
		}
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

export const infiniteTicTacToeLobby: Lobby<ITTTState> = {
	title: "Infinite Tic Tac Toe",
	goal: "Get three in a row on a board without edges.",
	rules: true,
	open: (seat) => ({
		kind: "joining",
		initiator: seat.host,
		...(seat.invited !== undefined && { invited: seat.invited }),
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

function build(state: Playing): DeclarativeBoard<ITTTState> {
	const size = 11;
	const mid = 5;
	const shown = newBoard(size, size, (x, y) => {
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
				range(-2, 2, (x): BoardButton<ITTTState> => {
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
									rematch(
										infiniteTicTacToe,
										infiniteTicTacToeLobby,
										[state.players.X, state.players.O],
										{ ...state, rematch: true },
										ctx,
									),
							} satisfies BoardButton<ITTTState>,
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

export const infiniteTicTacToe: Game<ITTTState> = element<ITTTState, string>({
	kind: "ITTT",
	usageKey: GAME_USAGE,
	...names,
	render(state) {
		if (state.kind === "joining")
			return lobbyView(infiniteTicTacToeLobby, {
				host: state.initiator,
				invited: state.invited,
			});
		if (state.kind === "canceled")
			return canceledView(infiniteTicTacToeLobby, state.by);
		return playing.render(state);
	},
	async update(state, pressed, ctx): Promise<GameUpdate<ITTTState>> {
		const name = OLD_NAMES.get(pressed) ?? pressed;
		if (name === "rules") return hidden(RULES);
		if (state.kind === "joining")
			return (
				(await lobbyPress(
					infiniteTicTacToe,
					infiniteTicTacToeLobby,
					state,
					{ host: state.initiator, invited: state.invited },
					name,
					ctx,
				)) ?? err("Error! Unsupported " + name)
			);
		if (state.kind === "canceled") return err("This game was not started.");
		return await playing.update(state, name, ctx);
	},
});
