// src/bot/features/games/calculator/game.ts: what each press does to the state.

import { describe, expect, it } from "vitest";
import {
	calculator,
	createCalculator,
	type CalculatorState,
} from "../../../../../src/bot/features/games/calculator/game";
import { testCtx } from "../../../helpers/test-ctx";

/** Presses `names` in turn on a new calculator; the state after the last. */
async function pressAll(names: string[]): Promise<CalculatorState> {
	let state = createCalculator("1");
	for (const name of names) {
		const r = await calculator.update(
			state,
			name,
			testCtx({ userId: "1" }),
		);
		if (!("state" in r) || !r.state) throw new Error(`${name}: no state`);
		state = r.state;
	}
	return state;
}

describe("calculator", () => {
	it("an operator after a typed calculation does it first", async () => {
		expect(await pressAll(["I,1", "I,2", "O,+", "I,3", "O,×"])).toEqual({
			player: "1",
			current: "",
			previous: { operation: "×", number: "15" },
			before_eq: { operation: "+", lhs: "12", number: "3" },
		});
	});
});
