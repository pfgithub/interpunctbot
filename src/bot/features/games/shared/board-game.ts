// The board games (each game's rules.ts: the rules and boards, no Discord) as button games:
// paper soccer, ultimate tic tac toe, connect 4 and checkers. They share the lobby, the
// rules part and how a move button is pressed; each draws its own buttons (its game.ts).

import { type BoardRules } from "./board-rules";
import {
	element,
	type Catalog,
	type Ctx,
	type LayoutRow,
	type Localized,
	type Plain,
	type Text,
} from "../../../framework";
import {
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	OLD_RULES_BUTTON,
	buttonNameCodec,
	notDrawn,
	type Game,
	type GameUpdate,
} from "./game";
import { gameButton } from "./buttons";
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
} from "./lobby";
import { boardMessage } from "./board-view";
import { playersLine, resultLine, turnLine } from "./game-over";
import { buttonName, valueOf } from "./button-names";
import { drawn } from "./text";

/** A move's button: "E,<the move's key>" (board-rules.ts Move). */
const MOVE = "E";

export type BoardGameState<T> =
	| ({ mode: "joining" } & Joining)
	| Playing<T>
	| { mode: "canceled"; by?: string; expired?: true; reposted?: string };
type Playing<T> = {
	mode: "playing";
	state: T;
	/** when the last move was made, or the game began (ms; unset in games stored before) */
	moved?: number;
	/** the game is over and a rematch was posted: the link to it (true: posted before links were kept) */
	rematch?: true | string;
};

/** A board game: its rules and how it draws its board. */
type BoardGameDef<T> = {
	kind: string;
	game: BoardRules<T>;
	title: Localized<Plain>;
	/** one line on how to win */
	goal: Localized<Plain>;
	players: (state: T) => [string, string];
	/** the seat to move, 0 or 1 in the order of `players`; undefined once it's over */
	seat: (state: T) => 0 | 1 | undefined;
	/** each player's piece or colour, in the order of `players` */
	marks: (state: T) => [Text, Text];
	/** each player's colour on the bar while it's their move (GAME_ACCENT) */
	colors?: [number, number];
	/** what a press does now, while the game is on */
	hint: (state: T, t: Catalog) => Plain;
	/** the rules, as a list */
	rules: Localized<Text>;
	/** `moves`: the buttons of the moves there are; undefined when the game is over */
	board: (
		moves: ReadonlySet<string> | undefined,
		state: Playing<T>,
		t: Catalog,
	) => LayoutRow<string>[];
	/**
	 * The game ended by a player: Give Up by either player (`reason`: GAVE_UP_REASON), or
	 * a win claimed from one who stopped moving (ABANDONED_REASON); the player in seat
	 * `winner` wins (changes `state`)
	 */
	giveUp: (state: T, winner: 0 | 1, reason: string) => void;
};

/** A board game's element and lobby, from its rules and how it draws its board. */
export function boardGame<T>(
	def: BoardGameDef<T>,
): [
	Game<BoardGameState<T>>,
	SharedLobby<BoardGameState<T>>,
	(state: BoardGameState<T>) => Stage<BoardGameState<T>>,
] {
	const lobby = boardLobby(def);
	const stageOf = (state: BoardGameState<T>) => boardStage(def, state);
	const el: Game<BoardGameState<T>> = element<BoardGameState<T>, string>({
		kind: def.kind,
		usageKey: GAME_USAGE_KEY,
		openedBy: GAME_OPENED_BY,
		...buttonNameCodec,
		// the game is posted for everyone: in the server's language
		render(state, ctx) {
			const t = ctx.guildT;
			const stage = stageOf(state);
			// stageView draws both
			if (state.mode === "joining" || state.mode === "canceled")
				return stageView(t, lobby, stage)!;
			const moves =
				stage.is === "over"
					? undefined
					: new Set(def.game.moves(state.state).map((m) => m.button));
			const players = def.players(state.state);
			const marks = def.marks(state.state);
			const status = def.game.status(state.state);
			const seat = def.seat(state.state);
			return boardMessage(
				t,
				{
					title: def.title(t),
					status:
						"turn" in status
							? turnLine(
									t,
									status.turn,
									marks[
										def.seat(state.state) ??
											players.indexOf(status.turn)
									],
								)
							: resultLine(
									t,
									status.winner,
									status.reason,
									players,
								),
					board: drawn(def.game.render(state.state)),
					players: playersLine(
						t,
						players.map((id, i) => ({ id, mark: marks[i] })),
					),
					hint: def.hint(state.state, t),
					...(state.moved !== undefined && { moved: state.moved }),
					...(def.colors &&
						seat !== undefined && { turnColor: def.colors[seat] }),
					won: "winner" in status && status.winner !== undefined,
					rules: lobbyRules(t, lobby),
				},
				stage,
				def.board(moves, state, t),
			);
		},
		async update(state, name, ctx): Promise<GameUpdate<BoardGameState<T>>> {
			const by = ctx.user.id;
			if (name === OLD_RULES_BUTTON) return { state };
			const stage = stageOf(state);
			const shared = await stagePress(ctx, {
				game: el,
				lobby,
				state,
				stage,
				name,
			});
			if (shared) return shared;
			if (state.mode !== "playing" || stage.is === "over")
				return over(ctx.t);
			return await playPress(ctx, def, state, name, by);
		},
	});
	return [el, lobby, stageOf];
}

/** A board game's lobby: open for a second player, then the rules' first position. */
function boardLobby<T>(def: BoardGameDef<T>): SharedLobby<BoardGameState<T>> {
	return {
		title: def.title,
		goal: def.goal,
		rules: def.rules,
		open: (seat) => ({
			mode: "joining",
			...joining(seat),
		}),
		begin: (host, guest, ctx) => ({
			mode: "playing",
			state: def.game.setup([{ id: host }, { id: guest }]),
			moved: ctx.now(),
		}),
		canceled: (_, by) => ({ mode: "canceled", by }),
		expired: () => ({ mode: "canceled", expired: true }),
	};
}

/** Where a board game is: joining, canceled, being played or over. */
function boardStage<T>(
	def: BoardGameDef<T>,
	state: BoardGameState<T>,
): Stage<BoardGameState<T>> {
	if (state.mode === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.mode === "canceled") return canceledStage(state);
	if (!def.game.isOver(state.state)) return { is: "playing" };
	return overStage(state, def.players(state.state));
}

/** A press during play: Give Up by either player (or a claimed win), or a move button. */
async function playPress<T>(
	ctx: Ctx,
	def: BoardGameDef<T>,
	state: Playing<T>,
	name: string,
	by: string,
): Promise<GameUpdate<BoardGameState<T>>> {
	const status = def.game.status(state.state);
	const turns = {
		kind: def.kind,
		players: def.players(state.state),
		turn: "turn" in status ? status.turn : undefined,
		...(state.moved !== undefined && { moved: state.moved }),
	};
	const forfeited = await forfeitPress(ctx, name, {
		...turns,
		seat: def.seat(state.state),
		end(winner, reason) {
			def.giveUp(state.state, winner, reason);
			return state;
		},
	});
	if (forfeited) return forfeited;
	const pressed = valueOf(name, MOVE);
	if (pressed === undefined) notDrawn(name);
	const moves = def.game.moves(state.state);
	const notYours = await turnOf<BoardGameState<T>>(ctx, turns, by);
	if (notYours) return notYours;
	// a move button is enabled only for a move there is, and every move is the turn's
	const move = moves.find((m) => m.button === pressed && m.player.id === by);
	if (!move) throw new Error(`no move ${pressed} for the player to move`);
	return {
		state: {
			mode: "playing",
			state: move.apply(state.state),
			moved: ctx.now(),
		},
	};
}

/** A move button: enabled when the move is there. */
export const moveButton = (
	moves: ReadonlySet<string>,
	tile: string,
	label: Plain,
	style: "primary" | "secondary" = "secondary",
) =>
	gameButton(buttonName(MOVE, tile), label, style, {
		disabled: !moves.has(tile),
	});
