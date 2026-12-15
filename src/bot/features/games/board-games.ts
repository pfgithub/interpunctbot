// The gamelib games (gamelib/*.ts: the rules and boards, no Discord) as button games:
// paper soccer, ultimate tic tac toe, connect 4 and checkers. They share the joining flow,
// the rules button and how a move button is pressed; each draws its own buttons.

import { button, element, type Row } from "../../framework";
import * as checkers from "./checkers/rules";
import * as connect4 from "./connect4/rules";
import type { GameConfig } from "./shared/board";
import * as papersoccer from "./paper-soccer/rules";
import * as uttt from "./ultimate-tic-tac-toe/rules";
import {
	GAME_USAGE,
	rulesButton,
	board,
	btn,
	err,
	hidden,
	names,
	type Game,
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

export type GamelibState<T> =
	| { mode: "joining"; initiator: string; invited?: string }
	| Playing<T>
	| { mode: "canceled"; by?: string };
type Playing<T> = {
	mode: "playing";
	state: T;
	/** the game is over and a rematch was posted */
	rematch?: true;
};

const moreHelp = (url: string): Row<never> => [
	button({ label: "More Help", url, disabled: false }),
];

function gamelibGame<T>(def: {
	kind: string;
	game: GameConfig<T>;
	title: string;
	/** one line on how to win */
	goal: string;
	players: (state: T) => [string, string];
	rules: (state: T | undefined) => [string, Row<never>[]];
	/**
	 * `moves`: the buttons of the moves there are; undefined when the game is over.
	 * `rendered`: the gamelib's text of the board.
	 */
	board: (
		moves: ReadonlySet<string> | undefined,
		rendered: string[],
		state: Playing<T>,
	) => [content: string, rows: Row<string>[]];
	giveUp: (by: string, state: Playing<T>) => GameUpdate<GamelibState<T>>;
}): [Game<GamelibState<T>>, Lobby<GamelibState<T>>] {
	const lobby: Lobby<GamelibState<T>> = {
		title: def.title,
		goal: def.goal,
		rules: true,
		open: (seat) => ({
			mode: "joining",
			initiator: seat.host,
			...(seat.invited !== undefined && { invited: seat.invited }),
		}),
		begin: (host, guest) => ({
			mode: "playing",
			state: def.game.setup([{ id: host }, { id: guest }]),
		}),
		canceled: (_, by) => ({ mode: "canceled", by }),
	};
	const el: Game<GamelibState<T>> = element<GamelibState<T>, string>({
		kind: def.kind,
		usageKey: GAME_USAGE,
		...names,
		render(state) {
			if (state.mode === "joining")
				return lobbyView(lobby, {
					host: state.initiator,
					invited: state.invited,
				});
			if (state.mode === "canceled") return canceledView(lobby, state.by);
			const over = def.game.checkGameOver(state.state);
			const moves = over
				? undefined
				: new Set(def.game.getMoves(state.state).map((m) => m.button));
			const [content, rows] = def.board(
				moves,
				def.game.render(state.state),
				state,
			);
			return board(
				content,
				over && !state.rematch ? withRematch(rows) : rows,
			);
		},
		async update(state, name, ctx): Promise<GameUpdate<GamelibState<T>>> {
			const by = ctx.user.id;
			if (name === "rules")
				return hidden(
					...def.rules(
						state.mode === "playing" ? state.state : undefined,
					),
				);
			if (state.mode === "joining")
				return (
					(await lobbyPress(
						el,
						lobby,
						state,
						{ host: state.initiator, invited: state.invited },
						name,
						ctx,
					)) ?? err("Error! Unsupported " + name)
				);
			if (state.mode === "canceled")
				return err("This game was not started.");
			if (def.game.checkGameOver(state.state)) {
				if (name === "rematch" && !state.rematch)
					return await rematch(
						el,
						lobby,
						def.players(state.state),
						{ ...state, rematch: true },
						ctx,
					);
				return err("The game is over");
			}
			if (name === "give_up") return def.giveUp(by, state);
			if (name.startsWith("E,")) {
				const pressed = name.replace("E,", "");
				const move = def.game
					.getMoves(state.state)
					.find((m) => m.button === pressed);
				if (!move || move.player.id !== by)
					return err("You can't do that.");
				return {
					state: { mode: "playing", state: move.apply(state.state) },
				};
			}
			return err("This button doesn't do anything in this game.");
		},
	});
	return [el, lobby];
}

/** A move button: enabled when the move is there. */
const move = (
	moves: ReadonlySet<string>,
	tile: string,
	label: string,
	style: "primary" | "secondary" = "secondary",
) => btn("E," + tile, label, style, { disabled: !moves.has(tile) });

export const [paperSoccer, paperSoccerLobby] = gamelibGame({
	kind: "PS2",
	game: papersoccer.papersoccer,
	title: "Paper Soccer",
	goal: "Move the ball one step at a time and get it to your end.",
	// a game has two players
	players: (s) => [s.players[0]!.id, s.players[1]!.id],
	rules: (state) => [
		"== **Paper Soccer** ==\n" +
			// a game has two players, and turn is 0 or 1
			(state
				? "⬆️ <@" +
					state.players[0]!.id +
					"> wins by getting the ball to the **top** of the screen.\n"
				: "") +
			(state
				? "⬇️ <@" +
					state.players[1]!.id +
					"> wins by getting the ball to the **bottom** of the screen.\n"
				: "") +
			"You cannot move across a line that has already been drawn.\n" +
			"If the location you move to already has a line, you get to keep going.\n" +
			"If you get the ball stuck, your opponent wins." +
			(state?.over
				? "\n\nThis game is over. <@" +
					state.players[state.turn]!.id +
					"> won (" +
					state.over.reason +
					")"
				: ""),
		[],
	],
	board(moves, rendered) {
		// papersoccer's render returns the rules and the board
		if (!moves) return [rendered[1]!, [[rulesButton()]]];
		const ts = papersoccer.buttonReactions;
		return [
			rendered[1]!,
			[
				[
					move(moves, ts.aa, "↖"),
					move(moves, ts.ba, "↑"),
					move(moves, ts.ca, "↗️"),
				],
				[
					move(moves, ts.ab, "←"),
					btn("none", " ", "secondary", { disabled: true }),
					move(moves, ts.cb, "→"),
				],
				[
					move(moves, ts.ac, "↙"),
					move(moves, ts.bc, "↓"),
					move(moves, ts.cc, "↘"),
				],
				[rulesButton(), btn("give_up", "Give Up", "deny")],
			],
		];
	},
	giveUp(by, playing) {
		const s = playing.state;
		// a game has two players, and turn is 0 or 1
		if (s.players[s.turn]!.id !== by) return err("It's not your turn");
		// the other player wins
		s.turn = (s.turn + 1) % s.players.length;
		s.over = { reason: "Other player gave up", gaveUp: true };
		return { state: playing };
	},
});

export const [ultimateTicTacToe, ultimateTicTacToeLobby] = gamelibGame({
	kind: "UTTT",
	game: uttt.ultimatetictactoe,
	title: "Ultimate Tic Tac Toe",
	goal: "Win three small boards in a row.",
	players: (s) => [s.players.x.id, s.players.o.id],
	rules: () => [
		"- On your turn, select which board to play on (if you have a choice) and then play your x/o.\n" +
			"- When you get 3 in a row on a small board, you win that board.\n" +
			"- To win the game, win 3 small boards in a row (up/down, left/right, or diagonal)\n" +
			"- The square you play on determines which board your opponent must play on next.",
		[moreHelp("https://interpunct.info/help/fun/ultimatetictactoe")],
	],
	board(moves, rendered, playing) {
		// render returns the board
		if (!moves) return [rendered[0]!, [[rulesButton()]]];
		const ts = uttt.tileset.tiles;
		const status = playing.state.status;
		const picking = status.s === "playing" && status.board === "pick";
		const style = picking ? "primary" : "secondary";
		// i is 0 to 8, a square of the board
		const n = (i: number) =>
			move(moves, ts.buttons[i]!, String(i + 1), style);
		return [
			rendered[0]!,
			[
				[n(0), n(1), n(2)],
				[n(3), n(4), n(5)],
				[n(6), n(7), n(8)],
				[
					move(moves, ts.backbtn, "⎌", "primary"),
					rulesButton(),
					btn("give_up", "Give Up", "deny"),
				],
			],
		];
	},
	giveUp(by, playing) {
		const s = playing.state;
		if (s.status.s !== "playing" || s.players[s.status.turn].id !== by)
			return err("You can't do that.");
		s.status = {
			s: "winner",
			winner: s.players[s.status.turn === "x" ? "o" : "x"],
			reason: "Other player gave up",
			gaveUp: true,
		};
		return { state: playing };
	},
});

export const [connectFour, connectFourLobby] = gamelibGame({
	kind: "C4",
	game: connect4.connect4,
	title: "Connect 4",
	goal: "Get four in a row, in any direction.",
	players: (s) => [s.players.r.id, s.players.y.id],
	rules: () => [
		"Try to get 4 in a row in any direction, including diagonal.",
		[],
	],
	board(moves, rendered) {
		// render returns the board; i is 0 to 6, a column
		if (!moves) return [rendered[0]!, [[rulesButton()]]];
		const ts = connect4.tileset.tiles;
		const n = (i: number) => move(moves, ts.buttons[i]!, String(i + 1));
		return [
			rendered[0]!,
			[
				[n(0), n(1), n(2), n(3)],
				[n(4), n(5), n(6)],
				[rulesButton(), btn("give_up", "Give Up", "deny")],
			],
		];
	},
	giveUp(by, playing) {
		const s = playing.state;
		if (s.status.s !== "playing" || s.players[s.turn].id !== by)
			return err("It's not your turn.");
		s.status = {
			s: "winner",
			winner: s.players[s.turn === "r" ? "y" : "r"],
			reason: "Other player gave up",
			gaveUp: true,
		};
		return { state: playing };
	},
});

const PIECES = [..."123456789ABC"];

export const [checkersGame, checkersLobby] = gamelibGame({
	kind: "CHK",
	game: checkers.checkers,
	title: "Checkers",
	goal: "Capture all your opponent's pieces.",
	players: (s) => [s.players.red.id, s.players.black.id],
	rules: () => [
		"Try to capture all your opponent's pieces.",
		[moreHelp("http://www.darkfish.com/checkers/rules.html")],
	],
	board(moves, rendered) {
		// render returns the board; i is 0 to 11, a piece
		if (!moves) return [rendered[0]!, [[rulesButton()]]];
		const ts = checkers.tileset.tiles.interaction;
		const piece = (i: number) => move(moves, ts.pieces[i]!, PIECES[i]!);
		return [
			rendered[0]!,
			[
				[
					move(moves, ts.arrows.ul, "↖"),
					move(moves, ts.arrows.ur, "↗"),
					rulesButton(),
				],
				[
					move(moves, ts.arrows.dl, "↙"),
					move(moves, ts.arrows.dr, "↘"),
					btn("give_up", "Give Up", "deny"),
				],
				[piece(0), piece(1), piece(2), piece(3)],
				[piece(4), piece(5), piece(6), piece(7)],
				[piece(8), piece(9), piece(10), piece(11)],
			],
		];
	},
	giveUp(by, playing) {
		const s = playing.state;
		if (s.status.s === "winner" || s.status.s === "tie")
			return err("The game is over.");
		if (s.players[s.status.turn].id !== by)
			return err("You can't do that.");
		s.status = {
			s: "winner",
			reason: "Other p. gave up",
			gaveUp: true,
			winner: s.players[s.status.turn === "red" ? "black" : "red"],
		};
		checkers.updateOverlay(s);
		return { state: playing };
	},
});
