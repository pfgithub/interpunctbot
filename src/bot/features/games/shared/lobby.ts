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
	md,
	mention,
	row,
	textBlock,
	type Button,
	type Ctx,
	type Layout,
	type Row,
} from "../../../framework";
import {
	btn,
	err,
	playAgainstYourself,
	rulesButton,
	type Game,
	type GameUpdate,
} from "./button-games";
import { countStarted } from "../metrics";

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
	title: string;
	/** one line on how to win */
	goal: string;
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

/** The lobby's message. The member challenged is pinged when it's posted. */
export function lobbyView<S>(l: Lobby<S>, seat: Seat): Layout<string> {
	const who =
		seat.invited === undefined
			? md`${at(seat.host)} wants to play. Anyone can join.`
			: md`${at(seat.host)} challenges ${at(seat.invited, true)}.`;
	return layout([
		container({}, [
			textBlock(md`### ${l.title}\n${who}\n-# ${l.goal}`),
			row<string>(
				btn("join", "Join", "accept"),
				btn("end", "Cancel", "deny"),
				...(l.rules ? [rulesButton()] : []),
			),
		]),
	]);
}

/** A lobby that was closed: by whom, when the state knows. */
export function canceledView<S>(l: Lobby<S>, by?: string): Layout<string> {
	return layout([
		container({}, [
			textBlock(
				by === undefined
					? md`### ${l.title}\nCanceled.`
					: md`### ${l.title}\nCanceled by ${at(by)}.`,
			),
		]),
	]);
}

/**
 * A press on the lobby: Join (and the copy's Play against yourself) and Cancel; undefined
 * for the game's other buttons (its Rules).
 */
export async function lobbyPress<S>(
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
	if (name === "end") {
		if (by !== seat.host && by !== seat.invited)
			return err(
				seat.invited === undefined
					? md`Only ${at(seat.host)} can cancel.`.markdown
					: md`Only ${at(seat.host)} or ${at(seat.invited)} can cancel.`
							.markdown,
			);
		return { state: l.canceled(seat, by) };
	}
	if (name !== "join" && name !== "join_anyway") return undefined;
	if (seat.invited !== undefined && by !== seat.invited)
		return err(
			by === seat.host
				? md`Wait for ${at(seat.invited)} to join.`.markdown
				: md`${at(seat.host)} challenged ${at(seat.invited)}, so only they can join.`
						.markdown,
		);
	if (by === seat.host && name !== "join_anyway") {
		if (l.forTwo)
			return err(
				`Wait for someone else to join: ${l.title.toLowerCase()} is for two.`,
			);
		return await playAgainstYourself(game, state, ctx);
	}
	return { state: l.begin(seat.host, by, ctx) };
}

/** The button a finished game shows until someone presses it. */
export const rematchButton = (): Button<string> =>
	btn("rematch", "Rematch", "primary");

/** `rows` with Rematch at the end of the last row (or a row of its own). */
export function withRematch(rows: Row<string>[]): Row<string>[] {
	const last = rows.at(-1);
	if (last && last.length < 5 && last.every((c) => c.type === "button"))
		return [...rows.slice(0, -1), [...last, rematchButton()]];
	return [...rows, [rematchButton()]];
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
	if (!players.includes(by))
		return err("Only the players can start a rematch.");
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
