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
	playAgainstYourself,
	RULES_EMOJI,
	type BoardButton,
	type DeclarativeBoard,
	type Game,
} from "./shared/button-games";

type Mark = "X" | "O";
/** "x|y" → the mark there */
type InfiniteBoard = { [key: string]: Mark | undefined };

export type ITTTState =
	| { kind: "joining"; initiator: string }
	| { kind: "canceled" }
	| {
			kind: "playing";
			board: InfiniteBoard;
			center: [number, number];
			turn: Mark;
			players: { X: string; O: string };
			over?: { winner: Mark | "Tie"; reason: string };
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

function build(state: ITTTState): DeclarativeBoard<ITTTState> {
	const rules: BoardButton<ITTTState> = {
		label: "Rules",
		style: "secondary",
		emoji: RULES_EMOJI,
		name: "RULES",
		press: () =>
			hidden(
				"Try to get three in a row. The place you go becomes the center for next turn.",
			),
	};
	if (state.kind === "joining")
		return {
			content:
				"<@" +
				state.initiator +
				"> is starting a game of ∞ **Infinite Tic Tac Toe**",
			rows: [
				[
					{
						label: "Join Game",
						style: "accept",
						name: "JOIN",
						async press(ctx) {
							const playing: ITTTState = {
								kind: "playing",
								board: {},
								center: [0, 0],
								turn: "X",
								players: { X: state.initiator, O: ctx.user.id },
							};
							if (ctx.user.id === state.initiator)
								return await playAgainstYourself(
									infiniteTicTacToe,
									playing,
									ctx,
								);
							return { state: playing };
						},
					},
					{
						label: "Cancel",
						style: "deny",
						name: "CANCEL",
						press: (ctx) =>
							ctx.user.id !== state.initiator
								? err("You can't cancel someone else's game.")
								: { state: { kind: "canceled" } },
					},
					rules,
				],
			],
		};
	if (state.kind === "canceled")
		return { content: "Canceled game.", rows: [] };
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
		rows: range(-2, 2, (y) =>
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
	};
}

export const infiniteTicTacToe: Game<ITTTState> = element<ITTTState, string>({
	kind: "ITTT",
	usageKey: GAME_USAGE,
	...names,
	...declarative(build),
});

export const newInfiniteTicTacToe = (author: string): ITTTState => ({
	kind: "joining",
	initiator: author,
});
