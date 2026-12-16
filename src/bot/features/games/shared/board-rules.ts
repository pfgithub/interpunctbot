// What a board game's rules (each game's rules.ts) give the button game that plays them
// (board-game.ts): no Discord, only the state, its moves and its text.

export type Player = { id: string };

/** A board game's status: whose turn it is, or the winner (none: a tie) and why. */
export type Status =
	{ turn: string } | { winner: string | undefined; reason?: string };

/** A move the player can make now: the button that makes it, and what it does. */
export type Move<State> = {
	/** the move button's key: the custom_id carries it after "E," */
	button: string;
	player: Player;
	/** the state after the move (it may change `state` and return it) */
	apply: (state: State) => State;
};

export type BoardRules<State> = {
	setup: (players: Player[]) => State;
	moves: (state: State) => Move<State>[];
	/** the board, drawn as text */
	render: (state: Readonly<State>) => string;
	/** whose turn it is (a player's id), or how the game ended */
	status: (state: Readonly<State>) => Status;
	isOver: (state: Readonly<State>) => boolean;
};
