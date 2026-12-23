// src/bot/features/games/game-metrics.ts: game endings and abandoned games in the metrics.

import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderMetrics } from "../../../../../src/observability/bot-metrics";
import {
	countAbandoned,
	counted,
	registerGameMetrics,
} from "../../../../../src/bot/features/games/game-metrics";
import {
	ticTacToe,
	ticTacToeLobby,
} from "../../../../../src/bot/features/games/tic-tac-toe/game";
import {
	circleGame,
	circleGameLobby,
} from "../../../../../src/bot/features/games/circle-game/game";
import {
	checkers,
	checkersLobby,
} from "../../../../../src/bot/features/games/checkers/game";
import {
	connectFour,
	connectFourLobby,
} from "../../../../../src/bot/features/games/connect-four/game";
import {
	paperSoccer,
	paperSoccerLobby,
} from "../../../../../src/bot/features/games/paper-soccer/game";
import {
	ultimateTicTacToe,
	ultimateTicTacToeLobby,
} from "../../../../../src/bot/features/games/ultimate-tic-tac-toe/game";
import {
	battleship,
	battleshipLobby,
} from "../../../../../src/bot/features/games/battleship/game";
import {
	GIVE_UP,
	type Game,
} from "../../../../../src/bot/features/games/shared/game";
import type { Lobby } from "../../../../../src/bot/features/games/shared/lobby";
import { testCtx } from "../../../helpers/test-ctx";
import { memoryElements } from "../../../helpers/memory-db";

/** A series's value; 0 before it has one (a histogram before its first observation). */
const sample = (line: string) =>
	Number(
		renderMetrics()
			.split("\n")
			.find((l) => l.startsWith(line + " "))
			?.split(" ")[1] ?? 0,
	);

// the games feature does this when the bot builds it; the counts below are then read as
// growth, since every test in the file counts into the one registry
beforeAll(() => registerGameMetrics());

describe("game metrics", () => {
	it("every game is exported at 0 from the start", async () => {
		// fresh modules: a registry nothing has counted into yet
		vi.resetModules();
		const metrics =
			await import("../../../../../src/observability/bot-metrics");
		const games =
			await import("../../../../../src/bot/features/games/game-metrics");
		games.registerGameMetrics();
		const fresh = (line: string) =>
			metrics
				.renderMetrics()
				.split("\n")
				.find((l) => l.startsWith(line + " "))
				?.split(" ")[1];
		expect(fresh('interpunct_games_started_total{game="battleship"}')).toBe(
			"0",
		);
		expect(
			fresh('interpunct_games_ended_total{game="trivia",how="nobody"}'),
		).toBe("0");
		expect(fresh('interpunct_games_abandoned_total{game="connect4"}')).toBe(
			"0",
		);
	});

	it("a press that ends a game counts the ending and its moves; later presses don't", async () => {
		const game = counted(ticTacToe);
		const before = sample(
			'interpunct_games_ended_total{game="tictactoe",how="gave_up"}',
		);
		const movesBefore = sample(
			'interpunct_game_moves_count{game="tictactoe"}',
		);
		const sumBefore = sample('interpunct_game_moves_sum{game="tictactoe"}');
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
		const r = await game.update(playing, GIVE_UP.confirmed, ctx);
		expect("state" in r && r.state).toMatchObject({ mode: "won" });
		expect(
			sample(
				'interpunct_games_ended_total{game="tictactoe",how="gave_up"}',
			),
		).toBe(before + 1);
		expect(sample('interpunct_game_moves_count{game="tictactoe"}')).toBe(
			movesBefore + 1,
		);
		expect(sample('interpunct_game_moves_sum{game="tictactoe"}')).toBe(
			sumBefore + 5,
		);
		// a press on the finished game changes nothing in the metrics
		if (!("state" in r) || !r.state) throw new Error("no state");
		await game.update(r.state, GIVE_UP.confirmed, ctx);
		expect(
			sample(
				'interpunct_games_ended_total{game="tictactoe",how="gave_up"}',
			),
		).toBe(before + 1);
	});

	it("deleted games that never ended are abandoned; others aren't", () => {
		const before = sample(
			'interpunct_games_abandoned_total{game="connect4"}',
		);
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
		).toBe(before + 1);
	});
});

describe("how each game ended", () => {
	const games = [
		["tictactoe", ticTacToe, ticTacToeLobby],
		["circlegame", circleGame, circleGameLobby],
		["papersoccer", paperSoccer, paperSoccerLobby],
		["ultimatetictactoe", ultimateTicTacToe, ultimateTicTacToeLobby],
		["connect4", connectFour, connectFourLobby],
		["checkers", checkers, checkersLobby],
		["battleship", battleship, battleshipLobby],
	] as const;
	it.each(games)("%s: Give Up counts as gave_up", async (name, g, lobby) => {
		const game = counted(g as Game<unknown>);
		const line = `interpunct_games_ended_total{game="${name}",how="gave_up"}`;
		const before = sample(line);
		const state = (lobby as Lobby<unknown>).begin("1", "2", testCtx({}));
		// whoever's turn it is gives up
		let r = await game.update(
			structuredClone(state),
			GIVE_UP.confirmed,
			testCtx({ userId: "1" }),
		);
		if (!("state" in r) || r.state === undefined)
			r = await game.update(
				structuredClone(state),
				GIVE_UP.confirmed,
				testCtx({ userId: "2" }),
			);
		expect("state" in r && r.state !== undefined).toBe(true);
		expect(sample(line)).toBe(before + 1);
	});
});

describe("games started", () => {
	const started = () =>
		sample('interpunct_games_started_total{game="tictactoe"}');
	const won = {
		mode: "won" as const,
		board: {
			grid: [
				["X", "X", "X"],
				["O", "O", " "],
				[" ", " ", " "],
			] as (" " | "X" | "O")[][],
		},
		player: "X" as const,
		players: { X: "1", O: "2" },
		win: { player: "X" as const, reason: "Three in a row" },
	};

	it("Rematch counts the new game as started", async () => {
		const ctx = testCtx({ userId: "2", elements: await memoryElements() });
		const before = started();
		const r = await counted(ticTacToe).update(
			structuredClone(won),
			"rematch",
			ctx,
		);
		// the finished game keeps the link to its rematch
		expect("state" in r && r.state).toMatchObject({
			rematch: expect.stringMatching(
				/^https:\/\/discord\.com\/channels\//,
			),
		});
		expect(ctx.sent).toHaveLength(1);
		expect(started()).toBe(before + 1);
	});

	it("a play-against-yourself copy counts as started", async () => {
		const ctx = testCtx({ userId: "1", elements: await memoryElements() });
		const before = started();
		const r = await ticTacToe.update(
			ticTacToeLobby.open({ host: "1" }),
			"join",
			ctx,
		);
		expect("response" in r && r.response).toBeTruthy();
		expect(started()).toBe(before + 1);
	});
});
