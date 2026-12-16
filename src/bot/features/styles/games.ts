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
	summary: (t) => t.styles.games.summary,
	async post(ctx) {
		const me = ctx.user.id;
		const t = ctx.guildT;
		const games = [
			[
				t.styles.games.ticTacToe,
				() => ticTacToe.post(ctx, ticTacToeLobby.open({ host: me })),
			],
			[
				t.styles.games.rockPaperScissors,
				() =>
					rockPaperScissors.post(
						ctx,
						rockPaperScissorsLobby.open({ host: me }),
					),
			],
			[
				t.styles.games.connectFour,
				() =>
					connectFour.post(ctx, connectFourLobby.open({ host: me })),
			],
			[
				t.styles.games.calculator,
				() => calculator.post(ctx, createCalculator(me)),
			],
		] as const;
		let n = 0;
		for (const [what, post] of games) {
			await postSample(ctx, { text: sampleLabel(t, "games", ++n, what) });
			await post();
		}
		return noAnswer;
	},
};
