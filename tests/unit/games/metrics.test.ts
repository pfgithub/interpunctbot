// src/bot/features/games/metrics.ts: game endings and abandoned games in the metrics.

import { describe, expect, it } from "vitest";
import { renderMetrics } from "../../../src/observability/metrics";
import {
	countAbandoned,
	counted,
} from "../../../src/bot/features/games/metrics";
import { ticTacToe } from "../../../src/bot/features/games/ttt";
import { testCtx } from "../../../src/bot/framework/testing";

const sample = (line: string) =>
	Number(
		renderMetrics()
			.split("\n")
			.find((l) => l.startsWith(line + " "))
			?.split(" ")[1] ?? NaN,
	);

describe("game metrics", () => {
	it("every game is exported at 0 from the start", () => {
		expect(
			sample('interpunct_games_started_total{game="battleship"}'),
		).toBe(0);
		expect(
			sample('interpunct_games_ended_total{game="trivia",how="nobody"}'),
		).toBe(0);
		expect(
			sample('interpunct_games_abandoned_total{game="connect4"}'),
		).toBe(0);
	});

	it("a press that ends a game counts the ending and its moves; later presses don't", async () => {
		const game = counted(ticTacToe);
		const before = sample(
			'interpunct_games_ended_total{game="tictactoe",how="gave_up"}',
		);
		const playing = {
			mode: "playing" as const,
			board: {
				grid: [
					[" ", " ", " "],
					[" ", " ", " "],
					[" ", " ", " "],
				] as (" " | "X" | "O")[][],
			},
			player: "X" as const,
			players: { X: "1", O: "2" },
		};
		const ctx = {
			...testCtx({ userId: "1" }),
			element: { id: 9, stage: 4 },
		};
		const r = await game.update(playing, "give_up", ctx);
		expect("state" in r && r.state).toMatchObject({ mode: "won" });
		expect(
			sample(
				'interpunct_games_ended_total{game="tictactoe",how="gave_up"}',
			),
		).toBe(before + 1);
		expect(sample('interpunct_game_moves_count{game="tictactoe"}')).toBe(1);
		expect(sample('interpunct_game_moves_sum{game="tictactoe"}')).toBe(5);
		// a press on the finished game changes nothing in the metrics
		if (!("state" in r) || !r.state) throw new Error("no state");
		await game.update(r.state, "give_up", ctx);
		expect(
			sample(
				'interpunct_games_ended_total{game="tictactoe",how="gave_up"}',
			),
		).toBe(before + 1);
	});

	it("deleted games that never ended are abandoned; others aren't", () => {
		countAbandoned([
			{
				kind: "C4",
				state: JSON.stringify({ mode: "joining", initiator: "1" }),
			},
			{ kind: "C4", state: JSON.stringify({ mode: "canceled" }) },
			{ kind: "CALC", state: JSON.stringify({ current: "" }) },
			{ kind: "C4", state: "{broken" },
		]);
		expect(
			sample('interpunct_games_abandoned_total{game="connect4"}'),
		).toBe(1);
	});
});
