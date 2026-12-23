// The games' element kinds and custom_id prefixes. They are stored in `elements.kind` and
// carried by every button already posted, so they stay as they are: opaque codes. Code
// names a game by its key here and never writes a code itself.
//
// A game goes by three names, each kept as it is:
//   its name     the key here: its text command, its id in /play (stored in a posted picker)
//                and its game metrics label ("tictactoe", "connect4", "rock_paper_scissors")
//   its kind     the value here, in stored elements and posted buttons ("TTT")
//   its folder   kebab-case, for the code only ("tic-tac-toe/")

/** Each game's element kind, by the game's name (its command and metrics name). */
export const GAME_KINDS = {
	tictactoe: "TTT",
	circlegame: "CG",
	papersoccer: "PS2",
	ultimatetictactoe: "UTTT",
	connect4: "C4",
	checkers: "CHK",
	infinitetictactoe: "ITTT",
	battleship: "BSG",
	rock_paper_scissors: "RPS",
	calculator: "CALC",
	goi: "GOI",
} as const;

export type GameName = keyof typeof GAME_KINDS;

/** The other elements of the games feature. */
export const OTHER_KINDS = {
	/** a battleship player's own board, opened from the game */
	battleshipPlayerBoard: "BSB",
	/** the battleship boards posted before the game could be played */
	battleshipOldBoard: "BTTL",
	/** /play's picker */
	picker: "PLAY",
	/** the Give Up confirmation, which only its presser sees */
	forfeit: "GFF",
} as const;

/** custom_id prefixes of the games' routes. */
export const ROUTE_PREFIXES = {
	/** `GAME|<id>|<kind>|<stage>|<name>`: a game button posted before games were elements */
	oldGame: "GAME",
	/** rock paper scissors buttons from before it was stored; all expired */
	expiredRockPaperScissors: "fancylib",
	/** `TRIVIA|<question>|<answer>`: a trivia question's answer, while it takes answers */
	triviaAnswer: "TRIVIA",
	/** `TRIVIA_AGAIN`: Another question, under a question's result */
	triviaAgain: "TRIVIA_AGAIN",
} as const;
