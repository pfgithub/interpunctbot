// How games say how they ended (shared/game-over.ts), with the reasons rows stored by every
// version of the games hold, and Give Up in a game against yourself.

import { describe, expect, it } from "vitest";
import { markdownOf } from "../../../../../src/bot/framework";
import { resultLine } from "../../../../../src/bot/features/games/shared/game-over";
import {
	GIVE_UP,
	type Game,
} from "../../../../../src/bot/features/games/shared/game";
import type { Lobby } from "../../../../../src/bot/features/games/shared/lobby";
import { checkersRules } from "../../../../../src/bot/features/games/checkers/rules";
import {
	ticTacToe,
	ticTacToeLobby,
} from "../../../../../src/bot/features/games/tic-tac-toe/game";
import {
	circleGame,
	circleGameLobby,
} from "../../../../../src/bot/features/games/circle-game/game";
import {
	infiniteTicTacToe,
	infiniteTicTacToeLobby,
} from "../../../../../src/bot/features/games/infinite-tic-tac-toe/game";
import {
	paperSoccer,
	paperSoccerLobby,
} from "../../../../../src/bot/features/games/paper-soccer/game";
import {
	connectFour,
	connectFourLobby,
} from "../../../../../src/bot/features/games/connect-four/game";
import {
	checkers,
	checkersLobby,
} from "../../../../../src/bot/features/games/checkers/game";
import {
	ultimateTicTacToe,
	ultimateTicTacToeLobby,
} from "../../../../../src/bot/features/games/ultimate-tic-tac-toe/game";
import { testCtx } from "../../../helpers/test-ctx";

const A = "100";
const B = "200";

describe("result lines", () => {
	const line = (winner: string | undefined, reason: string) =>
		markdownOf(resultLine(testCtx().t, winner, reason, [A, B]));

	it("say every reason the games ever stored in words", () => {
		expect({
			"tic tac toe, circle game: gave up": line(
				A,
				"Other player gave up.",
			),
			"checkers: gave up": line(A, "Other p. gave up"),
			"connect 4: won": line(A, "Won!"),
			"ultimate tic tac toe: won": line(A, "good at the game"),
			"infinite tic tac toe: won": line(A, "three in a row"),
			"infinite tic tac toe: tie": line(undefined, "Can't move."),
			"any game: gave up": line(B, "Other player gave up"),
			"paper soccer: trapped": line(A, "Other player got trapped"),
			"paper soccer: goal": line(A, "Got in goal"),
		}).toEqual({
			"tic tac toe, circle game: gave up":
				"🏆 <@100> won: <@200> gave up.",
			"checkers: gave up": "🏆 <@100> won: <@200> gave up.",
			"connect 4: won": "🏆 <@100> won: four in a row.",
			"ultimate tic tac toe: won":
				"🏆 <@100> won: three boards in a row.",
			"infinite tic tac toe: won": "🏆 <@100> won: three in a row.",
			"infinite tic tac toe: tie": "It's a tie: no moves left.",
			"any game: gave up": "🏆 <@200> won: <@100> gave up.",
			"paper soccer: trapped":
				"🏆 <@100> won: <@200> got the ball stuck.",
			"paper soccer: goal": "🏆 <@100> won: scored a goal.",
		});
	});

	it("an unknown reason ends in one full stop; an empty one is left out", () => {
		expect(line(A, "Some reason.")).toBe("🏆 <@100> won: some reason.");
		expect(line(A, "")).toBe("🏆 <@100> won.");
		expect(line(undefined, " ")).toBe("It's a tie.");
	});

	it("checkers' win stored with an empty reason was capturing every piece", () => {
		const state = checkersRules.setup([{ id: A }, { id: B }]);
		state.status = { s: "winner", winner: state.players.red, reason: "" };
		expect(checkersRules.status(state)).toEqual({
			winner: A,
			reason: "Captured every piece",
		});
	});
});

/**
 * Give Up against yourself: the seat to move gives up, so the other seat wins. Each game:
 * its lobby, how to put the second seat to move, and the seat that won (0 or 1).
 */
const SELF_GAMES: [
	string,
	Game<any>,
	Lobby<any>,
	(state: any) => void,
	(state: any) => number,
][] = [
	[
		"tic tac toe",
		ticTacToe,
		ticTacToeLobby,
		(s) => (s.player = "O"),
		(s) => (s.win.player === "X" ? 0 : 1),
	],
	[
		"circle game",
		circleGame,
		circleGameLobby,
		(s) => (s.player = "O"),
		(s) => (s.over.winner === "X" ? 0 : 1),
	],
	[
		"infinite tic tac toe",
		infiniteTicTacToe,
		infiniteTicTacToeLobby,
		(s) => (s.turn = "O"),
		(s) => (s.over.winner === "X" ? 0 : 1),
	],
	[
		"paper soccer",
		paperSoccer,
		paperSoccerLobby,
		(s) => (s.state.turn = 1),
		(s) => s.state.turn,
	],
	[
		"connect 4",
		connectFour,
		connectFourLobby,
		(s) => (s.state.turn = "y"),
		(s) => (s.state.status.winner === s.state.players.r ? 0 : 1),
	],
	[
		"checkers",
		checkers,
		checkersLobby,
		(s) => (s.state.status = { s: "selectpiece", turn: "black" }),
		(s) => (s.state.status.winner === s.state.players.red ? 0 : 1),
	],
	[
		"ultimate tic tac toe",
		ultimateTicTacToe,
		ultimateTicTacToeLobby,
		(s) => (s.state.status.turn = "o"),
		(s) => (s.state.status.winner === s.state.players.x ? 0 : 1),
	],
];

describe("Give Up in a game against yourself", () => {
	it.each(SELF_GAMES)(
		"%s: the seat to move gives up",
		async (_, game, lobby, secondToMove, winnerSeat) => {
			const giveUp = async (state: unknown) => {
				const r = await game.update(
					state,
					GIVE_UP.confirmed,
					testCtx({ userId: A }),
				);
				if (!("state" in r) || r.state === undefined)
					throw new Error("not given up");
				return winnerSeat(r.state);
			};
			const first = lobby.begin(A, A, testCtx());
			const second = lobby.begin(A, A, testCtx());
			secondToMove(second);
			expect([await giveUp(first), await giveUp(second)]).toEqual([1, 0]);
		},
	);

	it("between two members, the one who gives up loses, whoever's turn it is", async () => {
		const state = ticTacToeLobby.begin(A, B, testCtx());
		const r = await ticTacToe.update(
			state,
			GIVE_UP.confirmed,
			testCtx({ userId: B }),
		);
		expect("state" in r && r.state).toMatchObject({
			win: { player: "X" },
		});
	});
});
