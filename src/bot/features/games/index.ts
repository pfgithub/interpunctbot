// The games: every button game and rock paper scissors as persistent elements, trivia and
// randomword, /play and its picker, the games' text commands (`ip!<game>`), and the routes
// for buttons posted before the games were elements (old-ids.ts).

import type { Feature } from "../../framework";
import { battleship } from "./battleship/old-boards";
import { battleshipBoard, battleshipGame } from "./battleship/game";
import { calculator } from "./calculator/game";
import { circleGame } from "./circle-game/game";
import { commands } from "./commands";
import { gamesPage } from "./docs";
import {
	checkersGame,
	connectFour,
	paperSoccer,
	ultimateTicTacToe,
} from "./shared/board-game";
import { goi } from "./getting-over-it/game";
import { infiniteTicTacToe } from "./infinite-tic-tac-toe/game";
import { gamePicker } from "./play";
import { expiredRockPaperScissors, oldGameIds } from "./old-ids";
import { counted } from "./metrics";
import { rockPaperScissors } from "./rock-paper-scissors/game";
import { ticTacToe } from "./tic-tac-toe/game";

export const games: Feature = {
	name: "games",
	commands,
	// counted: each game's endings go to the game metrics (metrics.ts)
	elements: [
		counted(ticTacToe),
		counted(circleGame),
		counted(paperSoccer),
		counted(calculator),
		counted(ultimateTicTacToe),
		counted(connectFour),
		counted(checkersGame),
		counted(infiniteTicTacToe),
		counted(battleship),
		counted(battleshipGame),
		counted(battleshipBoard),
		counted(goi),
		counted(rockPaperScissors),
		gamePicker,
	],
	routes: [oldGameIds, expiredRockPaperScissors],
	docsPages: [gamesPage],
};
