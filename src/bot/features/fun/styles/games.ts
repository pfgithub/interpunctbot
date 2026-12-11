// Style samples of game boards: the UX samples' rock paper scissors as a components v2
// board, and today's games as they post themselves (their own elements and renders, so
// every button plays).

import { element, none } from "../../../framework";
import { calculator, newCalculator } from "../../games/calculator";
import { connectFour, newGamelibGame } from "../../games/gamelibgames";
import { newRockPaperScissors, rockPaperScissors } from "../../games/rps";
import { newTicTacToe, ticTacToe } from "../../games/ttt";
import { rpsSample } from "../../uxsamples/rps";
import { funOn, label, send, type Topic } from "./common";

/**
 * The UX samples' board (src/bot/features/uxsamples/rps.ts) under its own kind: that one
 * is registered only with INTERPUNCT_UX_SAMPLES=1.
 */
export const rpsBoard = element({
	...rpsSample,
	kind: "STYLESRPS",
	requires: funOn,
});

export const gamesTopic: Topic = {
	summary:
		"a components v2 game board (rock paper scissors as the UX samples draw it), and tic tac toe, rock paper scissors, connect 4 and the calculator as they look today",
	async post(ctx) {
		const me = ctx.user.id;
		const games = [
			[
				"a components v2 board: rock paper scissors in the new style",
				() =>
					rpsBoard.post(ctx, {
						p1: { id: me, choice: null },
						p2: null,
					}),
			],
			[
				"tic tac toe as it looks today",
				() => ticTacToe.post(ctx, newTicTacToe(me)),
			],
			[
				"rock paper scissors as it looks today",
				() => rockPaperScissors.post(ctx, newRockPaperScissors(me)),
			],
			[
				"connect 4 as it looks today (the board shows once someone joins)",
				() => connectFour.post(ctx, newGamelibGame(me)),
			],
			[
				"the calculator as it looks today",
				() => calculator.post(ctx, newCalculator(me)),
			],
		] as const;
		let n = 0;
		for (const [what, post] of games) {
			await send(ctx, { text: label("games", ++n, what) });
			await post();
		}
		return none;
	},
};
