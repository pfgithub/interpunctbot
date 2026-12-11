// The games: every button game, as persistent elements, and the routes for buttons they
// posted before (legacy.ts).

import type { Feature } from "../../framework";
import { battleship } from "./battleship";
import { calculator } from "./calculator";
import { circleGame } from "./circlegame";
import {
	checkersGame,
	connectFour,
	paperSoccer,
	ultimateTicTacToe,
} from "./gamelibgames";
import { goi } from "./goi";
import { infiniteTicTacToe } from "./ittt";
import { legacyGame } from "./legacy";
import { ticTacToe } from "./ttt";

export const games: Feature = {
	name: "games",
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
		goi,
	],
	routes: [legacyGame],
};
