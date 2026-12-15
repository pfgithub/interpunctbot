// Game metrics (src/observability/metrics.ts): games started and ended per game, how they ended, how many
// moves they took, and the games that never ended (counted when retention deletes them
// after 90 days without a press). The `game` label is the game's command name, from the
// fixed list below.

import {
	gameAbandoned,
	gameEnded,
	gameMetrics,
	gameStarted,
	type GameEnd,
} from "../../../observability/metrics";
import { whenElementsPurged } from "../../../jobs/retention";
import type { BattleshipState } from "./battleship/game";
import type { CircleGameState } from "./circle-game/game";
import type { BoardGameState } from "./shared/board-game";
import { checkersRules } from "./checkers/rules";
import { connectFourRules } from "./connect4/rules";
import { paperSoccerRules } from "./paper-soccer/rules";
import { ultimateTicTacToeRules } from "./ultimate-tic-tac-toe/rules";
import type { InfiniteTicTacToeState } from "./infinite-tic-tac-toe/game";
import { GAME_KINDS, type GameName } from "./shared/kinds";
import type { Game, GameUpdate } from "./shared/button-games";
import type { RockPaperScissorsState } from "./rock-paper-scissors/game";
import type { TicTacToeState } from "./tic-tac-toe/game";

/** Each game element kind's name in the metrics */
const GAME_NAMES = new Map<string, GameName>(
	Object.entries(GAME_KINDS).map(([name, kind]) => [kind, name as GameName]),
);

/** How a game with this state ended; undefined while it goes on (or for games that don't end). */
const ENDS = new Map<string, (state: never) => GameEnd | undefined>([
	[
		GAME_KINDS.tictactoe,
		(s: TicTacToeState) => {
			if (s.mode === "canceled") return "canceled";
			if (s.mode !== "won" || !s.win) return undefined;
			if (s.win.player === "Tie") return "tie";
			return s.win.gaveUp ? "gave_up" : "won";
		},
	],
	[
		GAME_KINDS.circlegame,
		(s: CircleGameState) => {
			if (s.mode === "canceled") return "canceled";
			if (s.mode !== "playing" || !s.over) return undefined;
			if (s.over.winner === "Tie") return "tie";
			return s.over.gaveUp ? "gave_up" : "won";
		},
	],
	[
		GAME_KINDS.papersoccer,
		boardGameEnd(paperSoccerRules, (s) =>
			s.over?.gaveUp ? "gave_up" : "won",
		),
	],
	[
		GAME_KINDS.ultimatetictactoe,
		boardGameEnd(ultimateTicTacToeRules, (s) =>
			s.status.s === "winner"
				? s.status.gaveUp
					? "gave_up"
					: "won"
				: "tie",
		),
	],
	[
		GAME_KINDS.connect4,
		boardGameEnd(connectFourRules, (s) =>
			s.status.s === "winner"
				? s.status.gaveUp
					? "gave_up"
					: "won"
				: "tie",
		),
	],
	[
		GAME_KINDS.checkers,
		boardGameEnd(checkersRules, (s) =>
			s.status.s === "winner"
				? s.status.gaveUp
					? "gave_up"
					: "won"
				: "tie",
		),
	],
	[
		GAME_KINDS.infinitetictactoe,
		(s: InfiniteTicTacToeState) => {
			if (s.kind === "canceled") return "canceled";
			if (s.kind !== "playing" || !s.over) return undefined;
			return s.over.winner === "Tie" ? "tie" : "won";
		},
	],
	[
		GAME_KINDS.battleship,
		(s: BattleshipState) => {
			if (s.phase === "canceled") return "canceled";
			if (s.phase !== "over" || !s.winner) return undefined;
			return s.winner.gaveUp ? "gave_up" : "won";
		},
	],
	[
		GAME_KINDS.rock_paper_scissors,
		(s: RockPaperScissorsState) => {
			if (!s.p1.choice || !s.p2?.choice) return undefined;
			return s.p1.choice === s.p2.choice ? "tie" : "won";
		},
	],
]);

function boardGameEnd<T>(
	game: { checkGameOver(state: T): boolean },
	how: (state: T) => GameEnd,
): (s: BoardGameState<T>) => GameEnd | undefined {
	return (s) => {
		if (s.mode === "canceled") return "canceled";
		if (s.mode !== "playing" || !game.checkGameOver(s.state))
			return undefined;
		return how(s.state);
	};
}

gameMetrics({
	started: [...GAME_NAMES.values(), "trivia", "randomword"],
	canEnd: [
		...[...ENDS.keys()].map((kind) => GAME_NAMES.get(kind)!),
		"trivia",
		"randomword",
	],
});

/** The game's name in the metrics. */
export const gameName = (kind: string) => GAME_NAMES.get(kind) ?? "_other";

/** Counts a game of this element kind as started (a game posted in a channel or offered privately). */
export const countStarted = (kind: string) => gameStarted(gameName(kind));

/**
 * The game with its endings counted: a press whose new state has ended a game that
 * hadn't, with the moves it took (the element's stage after the press).
 */
export function counted<S>(game: Game<S>): Game<S> {
	const end = ENDS.get(game.kind) as
		((s: S) => GameEnd | undefined) | undefined;
	if (!end) throw new Error(`counted: ${game.kind} has no ending in ENDS`);
	return {
		...game,
		async update(state, msg, ctx): Promise<GameUpdate<S>> {
			const before = end(state);
			const result = await game.update(state, msg, ctx);
			if (!before && "state" in result && result.state !== undefined) {
				const how = end(result.state);
				if (how)
					gameEnded(
						gameName(game.kind),
						how,
						ctx.element && ctx.element.stage + 1,
					);
			}
			return result;
		},
	};
}

/** The deleted rows' games that never ended (retention deletes unused rows). */
export function countAbandoned(
	rows: readonly { kind: string; state: string }[],
): void {
	for (const { kind, state } of rows) {
		const end = ENDS.get(kind);
		if (!end) continue;
		try {
			if (!end(JSON.parse(state) as never)) gameAbandoned(gameName(kind));
		} catch {
			// a state the game can't read: it couldn't be played either
		}
	}
}
whenElementsPurged(countAbandoned);
