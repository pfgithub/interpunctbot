// Style samples of game boards: the games as they post themselves (their own elements and
// renders, so every button plays). A board has no room for a label: the command says
// which it is.

import { noAnswer, type GuildCtx, type Plain } from "../../framework";
import { calculator, createCalculator } from "../games/calculator/game";
import { connectFourLobby, connectFour } from "../games/connect-four/game";
import {
	rockPaperScissors,
	rockPaperScissorsLobby,
} from "../games/rock-paper-scissors/game";
import { ticTacToe, ticTacToeLobby } from "../games/tic-tac-toe/game";
import type { Sample, Topic } from "./topic";

const game = (
	what: Plain | string,
	post: (ctx: GuildCtx) => Promise<unknown>,
): Sample => ({
	what,
	async post(ctx) {
		await post(ctx);
		return noAnswer;
	},
});

export const gamesTopic: Topic = {
	summary: (t) => t.styles.games.summary,
	samples: (t) => [
		game(t.styles.games.ticTacToe, (ctx) =>
			ticTacToe.post(ctx, ticTacToeLobby.open({ host: ctx.user.id })),
		),
		game(t.styles.games.rockPaperScissors, (ctx) =>
			rockPaperScissors.post(
				ctx,
				rockPaperScissorsLobby.open({ host: ctx.user.id }),
			),
		),
		game(t.styles.games.connectFour, (ctx) =>
			connectFour.post(ctx, connectFourLobby.open({ host: ctx.user.id })),
		),
		game(t.styles.games.calculator, (ctx) =>
			calculator.post(ctx, createCalculator(ctx.user.id)),
		),
	],
};
