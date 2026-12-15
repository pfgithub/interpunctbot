// The games: every button game and rock paper scissors as persistent elements, trivia and
// randomword, /play and its picker, the games' text commands (`ip!<game>`), the debug
// buttons, and the routes for buttons posted before the games moved here (legacy.ts).

import type { Feature } from "../../framework";
import { battleship } from "./battleship/old-boards";
import { battleshipBoard, battleshipGame } from "./battleship/game";
import { calculator } from "./calculator";
import { circleGame } from "./circlegame";
import { commands } from "./commands";
import { booButton, noneButton, testSafeMode } from "./debug";
import { gamesPage } from "./docs";
import {
	checkersGame,
	connectFour,
	paperSoccer,
	ultimateTicTacToe,
} from "./board-games";
import { goi } from "./goi";
import { infiniteTicTacToe } from "./ittt";
import { gamePicker } from "./play";
import { expiredFancylib, legacyGame } from "./old-ids";
import { counted } from "./metrics";
import { rockPaperScissors } from "./rps";
import { ticTacToe } from "./ttt";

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
	routes: [legacyGame, expiredFancylib, noneButton, booButton, testSafeMode],
	docsPages: [gamesPage],
};
