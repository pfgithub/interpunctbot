// The games: every button game and rock paper scissors as persistent elements, trivia and
// randomword, /play and its picker, the games' text commands (`ip!<game>`), and the routes
// for buttons posted before the games were elements (old-buttons.ts).

import type { Feature } from "../../framework";
import { battleshipOldBoard } from "./battleship/old-boards";
import { battleship, battleshipPlayerBoard } from "./battleship/game";
import { calculator } from "./calculator/game";
import { circleGame } from "./circle-game/game";
import { gameCommands } from "./commands";
import { gamesPage } from "./docs";
import { checkers } from "./checkers/game";
import { connectFour } from "./connect-four/game";
import { paperSoccer } from "./paper-soccer/game";
import { ultimateTicTacToe } from "./ultimate-tic-tac-toe/game";
import { gettingOverIt } from "./getting-over-it/game";
import { infiniteTicTacToe } from "./infinite-tic-tac-toe/game";
import { createPlay } from "./play";
import { createTrophies } from "./random-word/game";
import { textCommand } from "./shared/game-command";
import { expiredRockPaperScissors, oldGameIds } from "./old-buttons";
import { counted, registerGameMetrics } from "./game-metrics";

import { rockPaperScissors } from "./rock-paper-scissors/game";
import { ticTacToe } from "./tic-tac-toe/game";

/** The games feature, with its own state (random word's trophies) for this bot process. */
export function games(): Feature {
	registerGameMetrics();
	const { play, gamePicker, startGame } = createPlay({
		trophies: createTrophies(),
	});
	return {
		name: "games",
		commands: [play, ...gameCommands.map((c) => textCommand(c, startGame))],
		// counted: each game that ends has its endings in the game metrics (game-metrics.ts); the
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
}

/** The purged games that never ended, for the retention job (src/bot/app.ts). */
export { countAbandoned } from "./game-metrics";
