// How every game says whose turn it is, who plays what, and how it ended.

import { GAVE_UP_REASON } from "./game";

/** "It's <@player>'s turn (mark)." */
export function turnLine(player: string, mark?: string): string {
	return `It's <@${player}>'s turn${mark === undefined ? "" : ` (${mark})`}.`;
}

/**
 * Why a game ended, as a result line says it: the reason as stored ("Three in a row"), in
 * lower case after the colon; a give-up names who gave up when `players` tells who lost.
 */
function reasonText(
	winner: string | undefined,
	reason: string,
	players: readonly string[],
): string {
	const loser = players.find((p) => p !== winner);
	if (reason === GAVE_UP_REASON && winner !== undefined && loser)
		return `<@${loser}> gave up`;
	return reason.charAt(0).toLowerCase() + reason.slice(1);
}

/**
 * "🏆 <@winner> won: three in a row.", or "It's a tie: all spaces filled." with no winner;
 * the reason is optional. `players` (both players) lets a give-up name who gave up.
 */
export function resultLine(
	winner: string | undefined,
	reason?: string,
	players: readonly string[] = [],
): string {
	const result = winner === undefined ? "It's a tie" : `🏆 <@${winner}> won`;
	return reason === undefined
		? `${result}.`
		: `${result}: ${reasonText(winner, reason, players)}.`;
}

/** "X <@a> vs O <@b>", or without marks "<@a> vs <@b>". */
export function playersLine(
	players: readonly { id: string; mark?: string }[],
): string {
	return players
		.map((p) => (p.mark === undefined ? "" : p.mark + " ") + `<@${p.id}>`)
		.join(" vs ");
}
