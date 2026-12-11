// The gamelib games (gamelib/*.ts: the rules and boards, no Discord) as button games:
// paper soccer, ultimate tic tac toe, connect 4 and checkers. They share the joining flow,
// the rules button and how a move button is pressed; each draws its own buttons.

import { button, element, type Row } from "../../framework";
import * as checkers from "./gamelib/checkers";
import * as connect4 from "./gamelib/connect4";
import type { GameConfig } from "./gamelib/gamelib";
import * as papersoccer from "./gamelib/papersoccer";
import * as uttt from "./gamelib/ultimatetictactoe";
import {
	GAME_USAGE,
	RULES_EMOJI,
	board,
	btn,
	err,
	hidden,
	names,
	playAgainstYourself,
	type Game,
	type GameUpdate,
} from "./lib";

export type GamelibState<T> =
	| { mode: "joining"; initiator: string }
	| { mode: "playing"; state: T }
	| { mode: "canceled" };
type Playing<T> = { mode: "playing"; state: T };

const rulesButton = () =>
	btn("rules", "Rules", "secondary", { emoji: RULES_EMOJI });
const moreHelp = (url: string): Row<never> => [
	button({ label: "More Help", url, disabled: false }),
];

function gamelibGame<T>(def: {
	kind: string;
	game: GameConfig<T>;
	title: string;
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
}): Game<GamelibState<T>> {
	const el: Game<GamelibState<T>> = element<GamelibState<T>, string>({
		kind: def.kind,
		usageKey: GAME_USAGE,
		...names,
		render(state) {
			if (state.mode === "joining")
				return board(
					"<@" +
						state.initiator +
						"> is starting a game of " +
						def.title,
					[
						[
							btn("join", "Join Game", "accept"),
							btn("end", "Cancel", "deny"),
							rulesButton(),
						],
					],
				);
			if (state.mode === "canceled") return board("Canceled game.", []);
			const moves = def.game.checkGameOver(state.state)
				? undefined
				: new Set(def.game.getMoves(state.state).map((m) => m.button));
			return board(
				...def.board(moves, def.game.render(state.state), state),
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
			if (state.mode === "joining") {
				if (name === "join" || name === "join_anyway") {
					if (name !== "join_anyway" && by === state.initiator)
						return await playAgainstYourself(el, state, ctx);
					return {
						state: {
							mode: "playing",
							state: def.game.setup([
								{ id: state.initiator },
								{ id: by },
							]),
						},
					};
				}
				if (name === "end") {
					if (by !== state.initiator)
						return err(
							"Only <@" + state.initiator + "> can cancel.",
						);
					return { state: { mode: "canceled" } };
				}
				return err("Error! Unsupported " + name);
			}
			if (state.mode === "canceled")
				return err("This game was not started.");
			if (def.game.checkGameOver(state.state))
				return err("The game is over");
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
			return err("TODO support " + name);
		},
	});
	return el;
}

/** A move button: enabled when the move is there. */
const move = (
	moves: ReadonlySet<string>,
	tile: string,
	label: string,
	style: "primary" | "secondary" = "secondary",
) => btn("E," + tile, label, style, { disabled: !moves.has(tile) });

export const paperSoccer = gamelibGame({
	kind: "PS2",
	game: papersoccer.papersoccer,
	title: "Paper Soccer",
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
					"> wins win by getting the ball to the **bottom** of the screen.\n"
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
		s.over = { reason: "Other player gave up" };
		return { state: playing };
	},
});

export const ultimateTicTacToe = gamelibGame({
	kind: "UTTT",
	game: uttt.ultimatetictactoe,
	title: "Ultimate Tic Tac Toe",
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
		};
		return { state: playing };
	},
});

export const connectFour = gamelibGame({
	kind: "C4",
	game: connect4.connect4,
	title: "Connect 4",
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
		};
		return { state: playing };
	},
});

const PIECES = [..."123456789ABC"];

export const checkersGame = gamelibGame({
	kind: "CHK",
	game: checkers.checkers,
	title: "Checkers",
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
			winner: s.players[s.status.turn === "red" ? "black" : "red"],
		};
		checkers.updateOverlay(s);
		return { state: playing };
	},
});

export const newGamelibGame = <T>(author: string): GamelibState<T> => ({
	mode: "joining",
	initiator: author,
});
