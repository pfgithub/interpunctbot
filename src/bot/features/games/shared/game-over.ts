// How every game says it is over: who won and why, or a tie, then who played.

/** "<@winner> won! (reason)", or "Tie (reason)" with no winner; the reason is optional. */
export function resultLine(
	winner: string | undefined,
	reason?: string,
): string {
	const result = winner === undefined ? "Tie" : `<@${winner}> won!`;
	return reason === undefined ? result : `${result} (${reason})`;
}

/** "Players: X <@a>, O <@b>", or without marks "Players: <@a>, <@b>". */
export function playersLine(
	players: readonly { id: string; mark?: string }[],
): string {
	return (
		"Players: " +
		players
			.map(
				(p) =>
					(p.mark === undefined ? "" : p.mark + " ") + `<@${p.id}>`,
			)
			.join(", ")
	);
}

/** The result, then the players: the line a finished two-player game shows. */
export function gameOverLine(
	winner: string | undefined,
	reason: string | undefined,
	players: readonly { id: string; mark?: string }[],
): string {
	return `${resultLine(winner, reason)}. ${playersLine(players)}`;
}
