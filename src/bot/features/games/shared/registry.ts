// The two-player games by element kind, for what acts on a game from outside its own
// message: a lobby closing when nobody joined (lobby.ts) and the Give Up confirmation
// (forfeit.ts). The games feature registers them once (index.ts).

import type { Game } from "./game";
import type { Lobby, Stage } from "./lobby";

/** A two-player game: its element, its lobby and where a stored state is. */
export type TwoPlayerGame<S> = {
	game: Game<S>;
	lobby: Lobby<S>;
	stageOf(state: S): Stage<S>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the registry holds games of every state type
type AnyTwoPlayerGame = TwoPlayerGame<any>;

const games = new Map<string, AnyTwoPlayerGame>();

/** The games, by their element kind (the games feature registers them). */
export function registerTwoPlayerGames(
	list: readonly AnyTwoPlayerGame[],
): void {
	for (const g of list) games.set(g.game.kind, g);
}

/** The game of this element kind, if it is a registered two-player game. */
export const twoPlayerGame = (kind: string): AnyTwoPlayerGame | undefined =>
	games.get(kind);

/**
 * A stored state, read through the game's check if it has one (elements.ts
 * ElementDef.state); undefined if it doesn't fit.
 */
export function storedGameState<S>(
	game: Game<S>,
	stored: unknown,
): S | undefined {
	if (!game.state) return stored as S;
	const problems: string[] = [];
	const state = game.state(stored, game.kind, problems);
	return problems.length ? undefined : state;
}
