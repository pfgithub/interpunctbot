// How every two-player game starts and ends. One member opens a lobby, for anyone or for
// one member they challenge; Join starts the game on the same message, and Cancel (by
// either of them) closes it. When the game is over, either player can press Rematch,
// which posts a new lobby challenging the other.
//
// Each game keeps its own state, with its lobby as one of its states; these functions
// draw that state and answer its buttons, so the lobby looks and behaves the same in
// every game.

import {
	container,
	layout,
	mention,
	row,
	slashMention,
	textBlock,
	type Button,
	type Catalog,
	type Ctx,
	type Layout,
	type Localized,
	type Plain,
	type Row,
	type Text,
} from "../../../framework";
import { gameButton, rulesButton } from "./buttons";
import {
	gameMessage,
	refuse,
	unsupported,
	type Game,
	type GameUpdate,
} from "./game";
import { countStarted } from "../game-metrics";
import { plainOf } from "../../../framework";

/** Who opened the lobby, and whom they challenged (if anyone). */
export type Seat = { host: string; invited?: string };

/**
 * A lobby as a game stores it: who opened it (`initiator`) and whom they challenged.
 * Tic tac toe lobbies stored before every game used `initiator` name the host
 * `first_player`; seatOf reads either.
 */
export type Joining =
	| { initiator: string; invited?: string }
	| { first_player: string; invited?: string };

/** The lobby fields a game stores for this seat. */
export const joining = (
	seat: Seat,
): { initiator: string; invited?: string } => ({
	initiator: seat.host,
	...(seat.invited !== undefined && { invited: seat.invited }),
});

/** The seat of a stored lobby. */
export function seatOf(j: Joining): Seat {
	return {
		host: "initiator" in j ? j.initiator : j.first_player,
		...(j.invited !== undefined && { invited: j.invited }),
	};
}

/** What the lobby needs to know of a game. */
export type Lobby<S> = {
	/** the game's name, as /play lists it */
	title: Localized<Plain>;
	/** one line on how to win */
	goal: Localized<Plain>;
	/** the lobby has a Rules button (the game answers it) */
	rules?: true;
	/** a game you can't play against yourself */
	forTwo?: true;
	/** a new lobby */
	open(seat: Seat): S;
	/** the game, once `guest` joins `host` */
	begin(host: string, guest: string, ctx: Ctx): S;
	/** the lobby, closed by `by` */
	canceled(seat: Seat, by: string): S;
};

const at = (id: string, ping = false) => mention({ user: id, ping });

/** Who can cancel a lobby: the member who opened it, and the member they challenged. */
export function whoCanCancel(t: Catalog, seat: Seat): Text {
	return seat.invited === undefined
		? t.games.lobby.onlyHostCancels(at(seat.host))
		: t.games.lobby.onlyEitherCancels(at(seat.host), at(seat.invited));
}

/** The lobby's message. The member challenged is pinged when it's posted. */
function lobbyView<S>(t: Catalog, l: Lobby<S>, seat: Seat): Layout<string> {
	const lt = t.games.lobby;
	const who =
		seat.invited === undefined
			? lt.wantsToPlay(at(seat.host))
			: lt.challenges(at(seat.host), at(seat.invited, true));
	return layout([
		container({}, [
			textBlock(lt.view(l.title(t), who, l.goal(t))),
			row<string>(
				gameButton("join", lt.join, "accept"),
				gameButton("end", lt.cancel, "deny"),
				...(l.rules ? [rulesButton(t)] : []),
			),
		]),
	]);
}

/** A lobby that was closed: by whom, when the state knows. */
export function canceledView<S>(
	t: Catalog,
	l: Lobby<S>,
	by?: string,
): Layout<string> {
	return layout([
		container({}, [
			textBlock(
				by === undefined
					? t.games.lobby.canceled(plainOf(l.title(t)))
					: t.games.lobby.canceledBy(plainOf(l.title(t)), at(by)),
			),
		]),
	]);
}

/**
 * A press on the lobby: Join (and the copy's Play against yourself) and Cancel; undefined
 * for the game's other buttons (its Rules).
 */
async function lobbyPress<S>(
	ctx: Ctx,
	press: {
		game: Game<S>;
		lobby: Lobby<S>;
		state: S;
		seat: Seat;
		/** the button pressed */
		name: string;
	},
): Promise<GameUpdate<S> | undefined> {
	const { game, lobby: l, state, seat, name } = press;
	const by = ctx.user.id;
	const lt = ctx.t.games.lobby;
	if (name === "end") {
		if (by !== seat.host && by !== seat.invited)
			return refuse(whoCanCancel(ctx.t, seat));
		return { state: l.canceled(seat, by) };
	}
	if (name !== "join" && name !== "join_anyway") return undefined;
	if (seat.invited !== undefined && by !== seat.invited)
		return refuse(
			by === seat.host
				? lt.waitFor(at(seat.invited))
				: lt.onlyInvitedJoins(at(seat.host), at(seat.invited)),
		);
	if (by === seat.host && name !== "join_anyway") {
		if (l.forTwo) return refuse(lt.forTwo(plainOf(l.title(ctx.t))));
		return await playAgainstYourself(game, state, ctx);
	}
	return { state: l.begin(seat.host, by, ctx) };
}

/**
 * Joining your own game: a copy of the game, offered in a message only you see, whose
 * button joins it as the other player too.
 */
export async function playAgainstYourself<S>(
	game: Game<S>,
	state: S,
	ctx: Ctx,
): Promise<GameUpdate<S>> {
	const response = await game.create(ctx, state, {
		visibility: "private",
		first: () =>
			gameMessage(ctx.t.games.lobby.alreadyIn, [
				[
					gameButton(
						"join_anyway",
						ctx.t.games.lobby.playAgainstYourself,
						"secondary",
					),
				],
			]),
	});
	// the copy is a game of its own, ended (or abandoned) apart from the lobby
	countStarted(game.kind);
	return { response };
}

/** Rematch: what a finished game shows until someone presses it (its label: rematchButton). */
export const REMATCH = {
	name: "rematch",
	style: "primary",
} as const;

/** The button a finished game shows until someone presses it. */
export const rematchButton = (t: Catalog): Button<string> =>
	gameButton(REMATCH.name, t.games.shared.rematch, REMATCH.style);

/** `rows` with Rematch at the end of the last row (or a row of its own). */
function withRematch(t: Catalog, rows: Row<string>[]): Row<string>[] {
	const last = rows.at(-1);
	if (last && last.length < 5 && last.every((c) => c.type === "button"))
		return [...rows.slice(0, -1), [...last, rematchButton(t)]];
	return [...rows, [rematchButton(t)]];
}

/**
 * Rematch: a new lobby in the channel in which the presser challenges the other player
 * (or, for a game played alone, a new game against yourself). `pressed` is the finished
 * game without its Rematch button.
 */
export async function rematch<S>(
	ctx: Ctx,
	opts: {
		game: Game<S>;
		lobby: Lobby<S>;
		players: readonly [string, string];
		/** the finished game without its Rematch button */
		pressed: S;
	},
): Promise<GameUpdate<S>> {
	const { game, lobby: l, players, pressed } = opts;
	const by = ctx.user.id;
	if (!players.includes(by)) return notInGame(ctx.t, players, "rematch");
	const other = players[0] === by ? players[1] : players[0];
	await game.post(
		ctx,
		other === by
			? l.begin(by, by, ctx)
			: l.open({ host: by, invited: other }),
	);
	countStarted(game.kind);
	return { state: pressed };
}

// ---------------------------------------------------------------- what every game shares

/** Where a two-player game stands, for the presses and views every game shares. */
export type Stage<S> =
	| { is: "joining"; seat: Seat }
	| { is: "canceled"; by?: string }
	| { is: "playing" }
	| {
			is: "over";
			players: readonly [string, string];
			/** a rematch was posted already */
			rematched: boolean;
			/** the finished game once its Rematch is pressed */
			pressed(): S;
	  };

/** A finished game's stage: its two players, and whether its rematch was posted (Rematch marks it). */
export function overStage<S extends { rematch?: boolean }>(
	state: S,
	players: readonly [string, string],
): Stage<S> {
	return {
		is: "over",
		players,
		rematched: state.rematch === true,
		pressed: () => ({ ...state, rematch: true }),
	};
}

/** The answer to a press on a finished game. */
export const over = <S>(t: Catalog): GameUpdate<S> =>
	refuse(t.games.shared.over);

/** The answer to a press on a lobby that was canceled. */
export const canceledGame = <S>(t: Catalog): GameUpdate<S> =>
	refuse(t.games.lobby.canceledGame(slashMention("play")));

/** The lobby's and a canceled game's message; undefined once the game has started. */
export function stageView<S>(
	t: Catalog,
	l: Lobby<S>,
	stage: Stage<S>,
): Layout<string> | undefined {
	if (stage.is === "joining") return lobbyView(t, l, stage.seat);
	if (stage.is === "canceled") return canceledView(t, l, stage.by);
	return undefined;
}

/**
 * The presses every two-player game answers alike: the lobby's buttons, any press on a
 * canceled game, and Rematch on a finished one. Undefined for the game's own presses.
 */
export async function stagePress<S>(
	ctx: Ctx,
	press: {
		game: Game<S>;
		lobby: Lobby<S>;
		state: S;
		stage: Stage<S>;
		/** the button pressed */
		name: string;
	},
): Promise<GameUpdate<S> | undefined> {
	const { game, lobby, state, stage, name } = press;
	if (stage.is === "joining")
		return (
			(await lobbyPress(ctx, {
				game,
				lobby,
				state,
				seat: stage.seat,
				name,
			})) ?? unsupported(ctx.t)
		);
	if (stage.is === "canceled") return canceledGame(ctx.t);
	if (stage.is === "over" && name === REMATCH.name)
		return stage.rematched
			? over(ctx.t)
			: await rematch(ctx, {
					game,
					lobby,
					players: stage.players,
					pressed: stage.pressed(),
				});
	return undefined;
}

/** `rows`, with Rematch when the game is over and no rematch was posted. */
export const finishedRows = <S>(
	t: Catalog,
	stage: Stage<S>,
	rows: Row<string>[],
): Row<string>[] =>
	stage.is === "over" && !stage.rematched ? withRematch(t, rows) : rows;

/**
 * The answer to a press by someone who isn't playing: who is, and how to start a game of
 * your own (`what`: what only the players can do, play or start a rematch).
 */
export function notInGame<S>(
	t: Catalog,
	players: readonly string[],
	what: "play" | "rematch" = "play",
): GameUpdate<S> {
	const lt = t.games.lobby;
	const [a, b] = players;
	const who =
		a === undefined || b === undefined || a === b
			? at(a ?? b ?? "")
			: lt.both(at(a), at(b));
	const play = slashMention("play");
	return refuse(
		what === "play"
			? lt.onlyPlayersPlay(who, play)
			: lt.onlyPlayersRematch(who, play),
	);
}

/** The answer to a player's press while it's the other player's turn. */
const notYourTurn = <S>(t: Catalog, turn: string): GameUpdate<S> =>
	refuse(t.games.lobby.notYourTurn(at(turn)));

/**
 * Whose turn it is, for every game with turns: the answer for a player whose turn it
 * isn't or someone who isn't playing, undefined for the player to move.
 */
export function turnOf<S>(
	t: Catalog,
	players: readonly string[],
	turn: string,
	by: string,
): GameUpdate<S> | undefined {
	if (by === turn) return undefined;
	return players.includes(by) ? notYourTurn(t, turn) : notInGame(t, players);
}
