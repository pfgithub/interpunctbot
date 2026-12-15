// Style samples of game boards: the games as they post themselves (their own elements and
// renders, so every button plays).

import { noAnswer } from "../../framework";
import { calculator, createCalculator } from "../games/calculator/game";
import { connectFourLobby, connectFour } from "../games/connect-four/game";
import {
	rockPaperScissors,
	rockPaperScissorsLobby,
} from "../games/rock-paper-scissors/game";
import { ticTacToe, ticTacToeLobby } from "../games/tic-tac-toe/game";
import { sampleLabel, postSample, type Topic } from "./topic";

export const gamesTopic: Topic = {
	summary:
		"tic tac toe, rock paper scissors, connect 4 and the calculator as they look today",
	async post(ctx) {
		const me = ctx.user.id;
		const games = [
			[
				"tic tac toe as it looks today",
				() => ticTacToe.post(ctx, ticTacToeLobby.open({ host: me })),
			],
			[
				"rock paper scissors as it looks today",
				() =>
					rockPaperScissors.post(
						ctx,
						rockPaperScissorsLobby.open({ host: me }),
					),
			],
			[
				"connect 4 as it looks today (the board shows once someone joins)",
				() =>
					connectFour.post(ctx, connectFourLobby.open({ host: me })),
			],
			[
				"the calculator as it looks today",
				() => calculator.post(ctx, createCalculator(me)),
			],
		] as const;
		let n = 0;
		for (const [what, post] of games) {
			await postSample(ctx, { text: sampleLabel("games", ++n, what) });
			await post();
		}
		return noAnswer;
	},
};
