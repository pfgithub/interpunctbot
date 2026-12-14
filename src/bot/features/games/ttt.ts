// Tic tac toe: two players, three in a row wins.

import { element } from "../../framework";
import {
	GAME_USAGE,
	board,
	btn,
	err,
	names,
	playAgainstYourself,
	type GameUpdate,
} from "./shared/button-games";

type Tile = " " | "O" | "X";
type Grid = Tile[][];

export type TicTacToeState =
	| { mode: "joining"; first_player: string }
	| {
			mode: "playing" | "won";
			board: { grid: Grid };
			player: "O" | "X";
			players: { O: string; X: string };
			win?: { player: "X" | "O" | "Tie"; reason: string };
	  }
	| { mode: "canceled"; initiator: string };

/** Walks the grid from `start` while `step` says where to go next. */
function gridSearch(
	grid: Grid,
	start: [number, number],
	step: (tile: Tile, x: number, y: number) => [number, number] | "previous",
): { x: number; y: number; distance: number } | undefined {
	let [cx, cy] = start;
	let [x, y] = start;
	const w = grid[0]!.length; // the grid is 3 by 3
	const h = grid.length;
	for (let i = 0; ; i++) {
		if (i > 1000) throw new Error("gridSearch: no end after 1000 steps");
		const next =
			cx >= w || cx < 0 || cy >= h || cy < 0
				? "previous" // off the board
				: step(grid[cy]![cx]!, cx, cy); // inside, checked above
		if (next === "previous")
			return i === 0 ? undefined : { x, y, distance: i };
		[x, y] = [cx, cy];
		[cx, cy] = next;
	}
}

/** Whether the tile just placed at (x, y) makes three in a row. */
function threeInARow(grid: Grid, placedX: number, placedY: number): boolean {
	const tile = grid[placedY]![placedX]!; // the tile just placed
	if (tile === " ") throw new Error("threeInARow: an empty tile");
	const directions: [number, number][] = [
		[-1, -1],
		[-1, 0],
		[-1, 1],
		[0, -1],
	];
	return directions.some(([dx, dy]) => {
		const end = gridSearch(grid, [placedX, placedY], (t, x, y) =>
			t === tile ? [x + dx, y + dy] : "previous",
		)!;
		const line = gridSearch(grid, [end.x, end.y], (t, x, y) =>
			t === tile ? [x - dx, y - dy] : "previous",
		)!;
		return line.distance >= 3;
	});
}

const full = (grid: Grid) => grid.every((l) => l.every((t) => t !== " "));
const other = (player: "X" | "O"): "X" | "O" => (player === "X" ? "O" : "X");
const TILE_STYLE = { " ": "secondary", X: "primary", O: "accept" } as const;

export const ticTacToe = element<TicTacToeState, string>({
	kind: "TTT",
	usageKey: GAME_USAGE,
	...names,
	render(state) {
		if (state.mode === "joining")
			return board(
				"<@" +
					state.first_player +
					"> is starting a game of Tic Tac Toe",
				[
					[
						btn("join", "Join Game", "accept"),
						btn("end", "Cancel", "deny"),
					],
				],
			);
		if (state.mode === "canceled") return board("Canceled game.", []);
		const content =
			state.mode === "playing"
				? "It's your turn <@" +
					state.players[state.player] +
					">, You are " +
					state.player
				: state.win
					? (state.win.player === "Tie"
							? "There was a tie. "
							: "<@" +
								state.players[state.win.player] +
								"> won!") +
						" (" +
						state.win.reason +
						"). Players: X <@" +
						state.players.X +
						">, O: <@" +
						state.players.O +
						">"
					: "Someone won but I'm not sure who.";
		return board(content, [
			...state.board.grid.map((row, y) =>
				row.map((tile, x) =>
					btn("T," + x + "," + y, tile, TILE_STYLE[tile]),
				),
			),
			...(state.mode === "playing"
				? [[btn("give_up", "Give Up", "deny")]]
				: []),
		]);
	},
	async update(state, name, ctx): Promise<GameUpdate<TicTacToeState>> {
		const by = ctx.user.id;
		if (state.mode === "joining") {
			if (name === "join" || name === "join_anyway") {
				if (name !== "join_anyway" && by === state.first_player)
					return await playAgainstYourself(ticTacToe, state, ctx);
				return {
					state: {
						mode: "playing",
						board: {
							grid: [
								[" ", " ", " "],
								[" ", " ", " "],
								[" ", " ", " "],
							],
						},
						player: "X",
						players: { X: state.first_player, O: by },
					},
				};
			}
			if (name === "end") {
				if (by !== state.first_player)
					return err(
						"Only <@" + state.first_player + "> can cancel.",
					);
				return {
					state: { mode: "canceled", initiator: state.first_player },
				};
			}
			return err("Error! Unsupported " + name);
		}
		if (state.mode === "won") return err("This game is over.");
		if (state.mode === "canceled") return err("This game was not started.");
		if (by !== state.players[state.player]) {
			if (state.players.X !== by && state.players.O !== by)
				return err("You're not in this game");
			return err("It's not your turn");
		}
		if (name.startsWith("T,")) {
			// the T buttons' custom_ids are "T,<x>,<y>", a tile of the 3 by 3 grid
			const [, tx, ty] = name.split(",").map(Number);
			if (state.board.grid[ty!]![tx!] !== " ")
				return err("You must click an empty tile");
			state.board.grid[ty!]![tx!] = state.player;
			if (threeInARow(state.board.grid, tx!, ty!))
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
			return { state: { ...state, player: other(state.player) } };
		}
		if (name === "give_up")
			return {
				state: {
					...state,
					mode: "won",
					win: {
						player: other(state.player),
						reason: "Other player gave up.",
					},
				},
			};
		return err("Error! Unsupported " + name);
	},
});

export const newTicTacToe = (author: string): TicTacToeState => ({
	mode: "joining",
	first_player: author,
});
