// The games: every button game and rock paper scissors as persistent elements, trivia and
// randomword, their commands (`ip!<game>`, `/play <game>`), the debug buttons, and the
// routes for buttons posted before the games moved here (legacy.ts).

import type { Feature } from "../../framework";
import { battleship } from "./battleship";
import { battleshipBoard, battleshipGame } from "./battleship/game";
import { calculator } from "./calculator";
import { circleGame } from "./circlegame";
import { commands, playGroup } from "./commands";
import { booButton, noneButton, testSafeMode } from "./debug";
import {
	checkersGame,
	connectFour,
	paperSoccer,
	ultimateTicTacToe,
} from "./gamelibgames";
import { goi } from "./goi";
import { infiniteTicTacToe } from "./ittt";
import { expiredFancylib, legacyGame } from "./legacy";
import { rockPaperScissors } from "./rps";
import { ticTacToe } from "./ttt";

export const games: Feature = {
	name: "games",
	commands,
	slashGroups: [playGroup],
	elements: [
		ticTacToe,
		circleGame,
		paperSoccer,
		calculator,
		ultimateTicTacToe,
		connectFour,
		checkersGame,
		infiniteTicTacToe,
		battleship,
		battleshipGame,
		battleshipBoard,
		goi,
		rockPaperScissors,
	],
	routes: [legacyGame, expiredFancylib, noneButton, booButton, testSafeMode],
};
