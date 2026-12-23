// Tic tac toe: two players, three in a row wins.

import { playersLine, resultLine, turnLine } from "../shared/game-over";
import { boardMessage } from "../shared/board-view";
import { GAME_KINDS } from "../shared/kinds";
import {
	element,
	emoji,
	emojiText,
	fixedText,
	type Catalog,
	type Text,
} from "../../../framework";
import {
	type Game,
	GAME_ACCENT,
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	buttonNameCodec,
	giveUpMenu,
	refuse,
	type GameUpdate,
	notDrawn,
	markOfSeat,
	seatOfMark,
	otherMark,
} from "../shared/game";
import { inARow } from "../shared/grid";
import { gameButton } from "../shared/buttons";
import {
	forfeitPress,
	joining,
	over,
	seatOf,
	stagePress,
	stageView,
	turnOf,
	type Joining,
	type SharedLobby,
	type Stage,
	canceledStage,
	lobbyRules,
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
				/** the other player gave up, or stopped playing */
				gaveUp?: true;
			};
			/** when the last move was made, or the game began (ms; unset in games stored before) */
			moved?: number;
			/** a rematch was posted: the link to it (true: posted before links were kept) */
			rematch?: true | string;
	  }
	| {
			mode: "canceled";
			initiator: string;
			by?: string;
			expired?: true;
			/** the link to the lobby Post again opened */
			reposted?: string;
	  };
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
/** Each mark's emoji, the same on the buttons and in the lines, and its bar colour. */
const MARK = {
	X: { emoji: "ttt_x", color: GAME_ACCENT.blue },
	O: { emoji: "ttt_o", color: GAME_ACCENT.green },
} as const;
const markText = (mark: "X" | "O") => emojiText(MARK[mark].emoji);

export const ticTacToeLobby: SharedLobby<TicTacToeState> = {
	title: (t) => t.games.ticTacToe.title,
	goal: (t) => t.games.ticTacToe.goal,
	rules: (t) => t.games.ticTacToe.rules,
	open: (seat) => ({
		mode: "joining",
		...joining(seat),
	}),
	begin: (host, guest, ctx) => ({
		mode: "playing",
		moved: ctx.now(),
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
	expired: (seat) => ({
		mode: "canceled",
		initiator: seat.host,
		expired: true,
	}),
};

export const ticTacToe: Game<TicTacToeState> = element({
	kind: GAME_KINDS.tictactoe,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	// the game is posted for everyone: in the server's language
	render(state, ctx) {
		const t = ctx.guildT;
		const stage = ticTacToeStage(state);
		// stageView draws both
		if (state.mode === "joining" || state.mode === "canceled")
			return stageView(t, ticTacToeLobby, stage)!;
		const playing = state.mode === "playing";
		const rows = state.board.grid.map((row, y) => [
			...row.map((tile, x) =>
				gameButton(
					buttonName(TILE, x, y),
					fixedText(""),
					TILE_STYLE[tile],
					{
						...(tile !== " " && { emoji: emoji(MARK[tile].emoji) }),
						// a taken square can't be played; the board stays, but nobody
						// can play on it once it's over
						...((!playing || tile !== " ") && {
							disabled: true,
						}),
					},
				),
			),
			// after the squares, so they keep their places 1 to 9
			...(playing && y === state.board.grid.length - 1
				? [giveUpMenu(t)]
				: []),
		]);
		return boardMessage(
			t,
			{
				title: ticTacToeLobby.title(t),
				status: statusLine(t, state),
				players: playersLine(t, [
					{ mark: markText("X"), id: state.players.X },
					{ mark: markText("O"), id: state.players.O },
				]),
				hint: t.games.ticTacToe.hint,
				...(state.moved !== undefined && { moved: state.moved }),
				...(playing && { turnColor: MARK[state.player].color }),
				won: state.win !== undefined && state.win.player !== "Tie",
				rules: lobbyRules(t, ticTacToeLobby),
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
			stage: ticTacToeStage(state),
			name,
		});
		if (shared) return shared;
		if (state.mode !== "playing") return over(ctx.t);
		const turns = {
			kind: ticTacToe.kind,
			players: [state.players.X, state.players.O] as const,
			turn: state.players[state.player],
			...(state.moved !== undefined && { moved: state.moved }),
		};
		const forfeited = await forfeitPress<TicTacToeState>(ctx, name, {
			...turns,
			seat: seatOfMark(state.player),
			end: (winner, reason) => ({
				...state,
				mode: "won",
				win: {
					player: markOfSeat(winner),
					reason,
					gaveUp: true,
				},
			}),
		});
		if (forfeited) return forfeited;
		const notYours = await turnOf<TicTacToeState>(ctx, turns, ctx.user.id);
		if (notYours) return notYours;
		state.moved = ctx.now();
		const tile = pairOf(name, TILE);
		if (tile) {
			const [tx, ty] = tile;
			const row = state.board.grid[ty];
			// a taken square is disabled; a message posted before that drew it enabled
			if (row?.[tx] !== " ") return refuse(ctx.t.games.ticTacToe.taken);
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
		notDrawn(name);
	},
});

/** The line above the board: whose turn it is, or how the game ended. */
function statusLine(t: Catalog, state: Started): Text {
	const { X, O } = state.players;
	if (state.mode === "playing")
		return turnLine(t, state.players[state.player], markText(state.player));
	// a finished game stored without how it ended
	if (!state.win) return t.games.shared.over;
	return resultLine(
		t,
		state.win.player === "Tie"
			? undefined
			: state.players[state.win.player],
		state.win.reason,
		[X, O],
	);
}

export function ticTacToeStage(state: TicTacToeState): Stage<TicTacToeState> {
	if (state.mode === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.mode === "canceled") return canceledStage(state);
	if (state.mode === "playing") return { is: "playing" };
	return overStage(state, [state.players.X, state.players.O]);
}
