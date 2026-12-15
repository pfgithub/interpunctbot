// The games: every button game and rock paper scissors as persistent elements, trivia and
// randomword, /play and its picker, the games' text commands (`ip!<game>`), and the routes
// for buttons posted before the games were elements (old-ids.ts).

import type { Feature } from "../../framework";
import { battleshipOldBoard } from "./battleship/old-boards";
import { battleship, battleshipPlayerBoard } from "./battleship/game";
import { calculator } from "./calculator/game";
import { circleGame } from "./circle-game/game";
import { commands } from "./commands";
import { gamesPage } from "./docs";
import { checkers } from "./checkers/game";
import { connectFour } from "./connect-four/game";
import { paperSoccer } from "./paper-soccer/game";
import { ultimateTicTacToe } from "./ultimate-tic-tac-toe/game";
import { gettingOverIt } from "./getting-over-it/game";
import { infiniteTicTacToe } from "./infinite-tic-tac-toe/game";
import { gamePicker } from "./play";
import { expiredRockPaperScissors, oldGameIds } from "./old-buttons";
import { counted } from "./metrics";

import { rockPaperScissors } from "./rock-paper-scissors/game";
import { ticTacToe } from "./tic-tac-toe/game";

export const games: Feature = {
	name: "games",
	commands,
	// counted: each game that ends has its endings in the game metrics (metrics.ts); the
	// calculator and getting over it don't end, and a battleship board's ending is counted
	// on its game (battleship/game.ts)
	elements: [
		counted(ticTacToe),
		counted(circleGame),
		counted(paperSoccer),
		calculator,
		counted(ultimateTicTacToe),
		counted(connectFour),
		counted(checkers),
		counted(infiniteTicTacToe),
		battleshipOldBoard,
		counted(battleship),
		battleshipPlayerBoard,
		gettingOverIt,
		counted(rockPaperScissors),
		gamePicker,
	],
	routes: [oldGameIds, expiredRockPaperScissors],
	docsPages: [gamesPage],
};

/** The purged games that never ended, for the retention job (src/bot/app.ts). */
export { countAbandoned } from "./metrics";
