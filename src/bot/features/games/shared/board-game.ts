// The board games (each game's rules.ts: the rules and boards, no Discord) as button games:
// paper soccer, ultimate tic tac toe, connect 4 and checkers. They share the lobby, the
// rules button and how a move button is pressed; each draws its own buttons (its game.ts).

import { button, element, type Row } from "../../../framework";
import type { GameConfig } from "./board";
import {
	GAME_USAGE,
	board,
	btn,
	err,
	hidden,
	names,
	type Game,
	type GameUpdate,
} from "./button-games";
import {
	canceledView,
	lobbyPress,
	lobbyView,
	rematch,
	withRematch,
	type Lobby,
	joining,
	seatOf,
	type Joining,
} from "./lobby";

export type BoardGameState<T> =
	| ({ mode: "joining" } & Joining)
	| Playing<T>
	| { mode: "canceled"; by?: string };
export type Playing<T> = {
	mode: "playing";
	state: T;
	/** the game is over and a rematch was posted */
	rematch?: true;
};

/** A row with a link button to a game's full rules. */
export const moreHelp = (url: string): Row<never> => [
	button({ label: "More Help", url, disabled: false }),
];

/** A board game's element and lobby, from its rules and how it draws its board. */
export function boardGame<T>(def: {
	kind: string;
	game: GameConfig<T>;
	title: string;
	/** one line on how to win */
	goal: string;
	players: (state: T) => [string, string];
	rules: (state: T | undefined) => [string, Row<never>[]];
	/**
	 * `moves`: the buttons of the moves there are; undefined when the game is over.
	 * `rendered`: the rules' text of the board.
	 */
	board: (
		moves: ReadonlySet<string> | undefined,
		rendered: string[],
		state: Playing<T>,
	) => [content: string, rows: Row<string>[]];
	giveUp: (by: string, state: Playing<T>) => GameUpdate<BoardGameState<T>>;
}): [Game<BoardGameState<T>>, Lobby<BoardGameState<T>>] {
	const lobby: Lobby<BoardGameState<T>> = {
		title: def.title,
		goal: def.goal,
		rules: true,
		open: (seat) => ({
			mode: "joining",
			...joining(seat),
		}),
		begin: (host, guest) => ({
			mode: "playing",
			state: def.game.setup([{ id: host }, { id: guest }]),
		}),
		canceled: (_, by) => ({ mode: "canceled", by }),
	};
	const el: Game<BoardGameState<T>> = element<BoardGameState<T>, string>({
		kind: def.kind,
		usageKey: GAME_USAGE,
		...names,
		render(state) {
			if (state.mode === "joining")
				return lobbyView(lobby, seatOf(state));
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
		async update(state, name, ctx): Promise<GameUpdate<BoardGameState<T>>> {
			const by = ctx.user.id;
			if (name === "rules")
				return hidden(
					...def.rules(
						state.mode === "playing" ? state.state : undefined,
					),
				);
			if (state.mode === "joining")
				return (
					(await lobbyPress(ctx, {
						game: el,
						lobby,
						state,
						seat: seatOf(state),
						name,
					})) ?? err("Error! Unsupported " + name)
				);
			if (state.mode === "canceled")
				return err("This game was not started.");
			if (def.game.checkGameOver(state.state)) {
				if (name === "rematch" && !state.rematch)
					return await rematch(ctx, {
						game: el,
						lobby,
						players: def.players(state.state),
						pressed: { ...state, rematch: true },
					});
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
export const moveButton = (
	moves: ReadonlySet<string>,
	tile: string,
	label: string,
	style: "primary" | "secondary" = "secondary",
) => btn("E," + tile, label, style, { disabled: !moves.has(tile) });
