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
	// a reason stored by older code: in lower case after the colon
	return reason.charAt(0).toLowerCase() + reason.slice(1);
}

/**
 * "🏆 <@winner> won: three in a row.", or "It's a tie: all spaces filled." with no winner.
 * `players` (both players) lets a give-up name who gave up.
 */
export function resultLine(
	t: Catalog,
	winner: string | undefined,
	reason: string | Text,
	players: readonly string[] = [],
): Text {
	const r = t.games.result;
	const why = reasonText(t, winner, reason, players);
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
