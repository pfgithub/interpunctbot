// How games say how they ended (shared/game-over.ts), with the reasons rows stored by every
// version of the games hold.

import { describe, expect, it } from "vitest";
import { markdownOf } from "../../../../../src/bot/framework";
import { resultLine } from "../../../../../src/bot/features/games/shared/game-over";
import { checkersRules } from "../../../../../src/bot/features/games/checkers/rules";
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
