// Tic tac toe: two players, three in a row wins.

import { element, type Element } from "../../framework";
import {
	GAME_USAGE,
	board,
	btn,
	err,
	names,
	type GameUpdate,
} from "./shared/button-games";
import {
	canceledView,
	lobbyPress,
	lobbyView,
	rematch,
	withRematch,
	type Lobby,
} from "./shared/lobby";

type Tile = " " | "O" | "X";
type Grid = Tile[][];

export type TicTacToeState =
	| { mode: "joining"; first_player: string; invited?: string }
	| {
			mode: "playing" | "won";
			board: { grid: Grid };
			player: "O" | "X";
			players: { O: string; X: string };
			win?: { player: "X" | "O" | "Tie"; reason: string };
			/** a rematch was posted */
			rematch?: true;
	  }
	| { mode: "canceled"; initiator: string; by?: string };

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

export const ticTacToeLobby: Lobby<TicTacToeState> = {
	title: "Tic Tac Toe",
	goal: "Get three in a row.",
	open: (seat) => ({
		mode: "joining",
		first_player: seat.host,
		...(seat.invited !== undefined && { invited: seat.invited }),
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

export const ticTacToe: Element<TicTacToeState, string> = element<
	TicTacToeState,
	string
>({
	kind: "TTT",
	usageKey: GAME_USAGE,
	...names,
	render(state) {
		if (state.mode === "joining")
			return lobbyView(ticTacToeLobby, {
				host: state.first_player,
				invited: state.invited,
			});
		if (state.mode === "canceled")
			return canceledView(ticTacToeLobby, state.by);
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
		const rows = [
			...state.board.grid.map((row, y) =>
				row.map((tile, x) =>
					btn("T," + x + "," + y, tile, TILE_STYLE[tile]),
				),
			),
			...(state.mode === "playing"
				? [[btn("give_up", "Give Up", "deny")]]
				: []),
		];
		return board(
			content,
			state.mode === "won" && !state.rematch ? withRematch(rows) : rows,
		);
	},
	async update(state, name, ctx): Promise<GameUpdate<TicTacToeState>> {
		const by = ctx.user.id;
		if (state.mode === "joining")
			return (
				(await lobbyPress(
					ticTacToe,
					ticTacToeLobby,
					state,
					{ host: state.first_player, invited: state.invited },
					name,
					ctx,
				)) ?? err("Error! Unsupported " + name)
			);
		if (state.mode === "won") {
			if (name === "rematch" && !state.rematch)
				return await rematch(
					ticTacToe,
					ticTacToeLobby,
					[state.players.X, state.players.O],
					{ ...state, rematch: true },
					ctx,
				);
			return err("This game is over.");
		}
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
