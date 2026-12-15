// The board games (each game's rules.ts: the rules and boards, no Discord) as button games:
// paper soccer, ultimate tic tac toe, connect 4 and checkers. They share the lobby, the
// rules button and how a move button is pressed; each draws its own buttons (its game.ts).

import { type BoardRules } from "./board-rules";
import { button, element, type Row } from "../../../framework";
import {
	GAME_USAGE_KEY,
	answerPrivately,
	buttonNameCodec,
	gameMessage,
	refuse,
	type Game,
	type GameUpdate,
} from "./game";
import { gameButton } from "./buttons";
import {
	finishedRows,
	joining,
	over,
	seatOf,
	stagePress,
	stageView,
	type Joining,
	type Lobby,
	type Stage,
} from "./lobby";
import { buttonName, valueOf } from "./button-names";

/** A move's button: "E,<the move's key>" (board-rules.ts Move). */
const MOVE = "E";

export type BoardGameState<T> =
	| ({ mode: "joining" } & Joining)
	| Playing<T>
	| { mode: "canceled"; by?: string };
type Playing<T> = {
	mode: "playing";
	state: T;
	/** the game is over and a rematch was posted */
	rematch?: true;
};

/** A row with a link button to a game's full rules. */
export const moreHelp = (url: string): Row<never> => [
	button({ label: "More Help", url, disabled: false }),
];

/** A board game: its rules and how it draws its board. */
type BoardGameDef<T> = {
	kind: string;
	game: BoardRules<T>;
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
		rendered: string,
		state: Playing<T>,
	) => [content: string, rows: Row<string>[]];
	/** the player to move */
	turn: (state: T) => string;
	/** Give Up by either player: `winner`, the other one, wins (changes `state`) */
	giveUp: (state: T, winner: string) => void;
};

/** A board game's element and lobby, from its rules and how it draws its board. */
export function boardGame<T>(
	def: BoardGameDef<T>,
): [Game<BoardGameState<T>>, Lobby<BoardGameState<T>>] {
	const lobby = boardLobby(def);
	const stageOf = (state: BoardGameState<T>) => boardStage(def, state);
	const el: Game<BoardGameState<T>> = element<BoardGameState<T>, string>({
		kind: def.kind,
		usageKey: GAME_USAGE_KEY,
		...buttonNameCodec,
		render(state) {
			const stage = stageOf(state);
			// stageView draws both
			if (state.mode === "joining" || state.mode === "canceled")
				return stageView(lobby, stage)!;
			const moves =
				stage.is === "over"
					? undefined
					: new Set(def.game.moves(state.state).map((m) => m.button));
			const [content, rows] = def.board(
				moves,
				def.game.render(state.state),
				state,
			);
			return gameMessage(content, finishedRows(stage, rows));
		},
		async update(state, name, ctx): Promise<GameUpdate<BoardGameState<T>>> {
			const by = ctx.user.id;
			if (name === "rules")
				return answerPrivately(
					...def.rules(
						state.mode === "playing" ? state.state : undefined,
					),
				);
			const stage = stageOf(state);
			const shared = await stagePress(ctx, {
				game: el,
				lobby,
				state,
				stage,
				name,
			});
			if (shared) return shared;
			if (state.mode !== "playing" || stage.is === "over") return over();
			return playPress(def, state, name, by);
		},
	});
	return [el, lobby];
}

/** A board game's lobby: open for a second player, then the rules' first position. */
function boardLobby<T>(def: BoardGameDef<T>): Lobby<BoardGameState<T>> {
	return {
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
}

/** Where a board game is: joining, canceled, being played or over. */
function boardStage<T>(
	def: BoardGameDef<T>,
	state: BoardGameState<T>,
): Stage<BoardGameState<T>> {
	if (state.mode === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.mode === "canceled") return { is: "canceled", by: state.by };
	if (!def.game.isOver(state.state)) return { is: "playing" };
	return {
		is: "over",
		players: def.players(state.state),
		rematched: state.rematch === true,
		pressed: () => ({ ...state, rematch: true }),
	};
}

/** A press during play: Give Up by either player, or a move button. */
function playPress<T>(
	def: BoardGameDef<T>,
	state: Playing<T>,
	name: string,
	by: string,
): GameUpdate<BoardGameState<T>> {
	if (name === "give_up") {
		const players = def.players(state.state);
		if (!players.includes(by)) return refuse("You're not in this game.");
		// a player may give up at any time, on their turn or not
		def.giveUp(state.state, players[0] === by ? players[1] : players[0]);
		return { state };
	}
	const pressed = valueOf(name, MOVE);
	if (pressed === undefined)
		return refuse("This button doesn't do anything in this game.");
	const move = def.game.moves(state.state).find((m) => m.button === pressed);
	if (!move || move.player.id !== by)
		return refuse("You can't make that move.");
	return { state: { mode: "playing", state: move.apply(state.state) } };
}

/** A move button: enabled when the move is there. */
export const moveButton = (
	moves: ReadonlySet<string>,
	tile: string,
	label: string,
	style: "primary" | "secondary" = "secondary",
) =>
	gameButton(buttonName(MOVE, tile), label, style, {
		disabled: !moves.has(tile),
	});
