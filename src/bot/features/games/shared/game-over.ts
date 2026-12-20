// How every game says whose turn it is, who plays what, and how it ended.

import {
	mention,
	type Catalog,
	type Plain,
	type Text,
} from "../../../framework";
import { ABANDONED_REASON, GAVE_UP_REASON } from "./game";

type Reasons = Catalog["games"]["result"]["reasons"];

/**
 * The reasons a game stores with its result (in English: they are stored values), with
 * the catalog's words for each.
 */
const REASONS = new Map<string, keyof Reasons>([
	["Three in a row", "threeInARow"],
	["All spaces filled", "allSpacesFilled"],
	["Took the last circle", "tookLastCircle"],
	["Four in a row", "fourInARow"],
	["The board is full", "boardFull"],
	["Captured every piece", "capturedEveryPiece"],
	["Three boards in a row", "threeBoardsInARow"],
	["No board left to win", "noBoardLeft"],
	["No moves left", "noMovesLeft"],
	["Sank every ship", "sankEveryShip"],
	["Got in goal", "scoredGoal"],
	[GAVE_UP_REASON, "otherGaveUp"],
	[ABANDONED_REASON, "otherStoppedPlaying"],
	["Other player got trapped", "otherGotTrapped"],
]);

/**
 * Reasons as rows written before the games shared the words above hold them, with the
 * reason each means.
 */
const OLD_REASONS = new Map<string, string>([
	// tic tac toe and the circle game
	["Other player gave up.", GAVE_UP_REASON],
	// checkers
	["Other p. gave up", GAVE_UP_REASON],
	// connect 4, whose only win is four in a row
	["Won!", "Four in a row"],
	// ultimate tic tac toe, whose only win is three boards in a row
	["good at the game", "Three boards in a row"],
	// infinite tic tac toe
	["three in a row", "Three in a row"],
	["Can't move.", "No moves left"],
]);

/** paper soccer's reason for a win by the other player getting the ball stuck */
const TRAPPED_REASON = "Other player got trapped";

const at = (id: string) => mention({ user: id, ping: false });

/** "It's <@player>'s turn (mark)." */
export function turnLine(t: Catalog, player: string, mark?: Text): Text {
	return mark === undefined
		? t.games.result.turn(at(player))
		: t.games.result.turnWithMark(at(player), mark);
}

/**
 * Why a game ended, as a result line says it: the stored reason ("Three in a row") in the
 * catalog's words; a give-up (or paper soccer's ball stuck) names the loser when `players`
 * tells who lost. A reason given as Text is said as it is.
 */
export function reasonText(
	t: Catalog,
	winner: string | undefined,
	reason: string | Text,
	players: readonly string[],
): string | Text | Plain {
	if (typeof reason !== "string") return reason;
	reason = OLD_REASONS.get(reason) ?? reason;
	const loser = players.find((p) => p !== winner);
	if (winner !== undefined && loser) {
		if (reason === GAVE_UP_REASON) return t.games.result.gaveUp(at(loser));
		if (reason === ABANDONED_REASON)
			return t.games.result.stoppedPlaying(at(loser));
		if (reason === TRAPPED_REASON)
			return t.games.result.ballStuck(at(loser));
	}
	const known = REASONS.get(reason);
	if (known) return t.games.result.reasons[known];
	// any other reason: in lower case after the colon, which the line's own full stop ends
	const said = reason.trim().replace(/[.!]+$/, "");
	return said.charAt(0).toLowerCase() + said.slice(1);
}

/**
 * "🏆 <@winner> won: three in a row.", or "It's a tie: all spaces filled." with no winner;
 * "🏆 <@winner> won." or "It's a tie." when there is no reason to say. `players` (both
 * players) lets a give-up name who gave up.
 */
export function resultLine(
	t: Catalog,
	winner: string | undefined,
	reason: string | Text,
	players: readonly string[] = [],
): Text {
	const r = t.games.result;
	const why = reasonText(t, winner, reason, players);
	if (why === "") return winner === undefined ? r.tie : r.won(at(winner));
	return winner === undefined
		? r.tieBecause(why)
		: r.wonBecause(at(winner), why);
}

/** "X <@a> vs O <@b>", or without marks "<@a> vs <@b>". */
export function playersLine(
	t: Catalog,
	players: readonly { id: string; mark?: Text }[],
): Text {
	return players
		.map((p) =>
			p.mark === undefined
				? at(p.id)
				: t.games.result.marked(p.mark, at(p.id)),
		)
		.reduce((a, b) => t.games.result.versus(a, b));
}
