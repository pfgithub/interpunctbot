// Game metrics (src/observability/metrics.ts): games started and ended per game, how they ended, how many
// moves they took, and the games that never ended (counted when retention deletes them
// after 90 days without a press). The `game` label is the game's command name, from the
// fixed list below.

import {
	gameAbandoned,
	gameEnded,
	gameMetrics,
	type GameEnd,
} from "../../../observability/metrics";
import { whenElementsPurged } from "../../../jobs/retention";
import type { BattleshipGameState } from "./battleship/game";
import type { CirclegameState } from "./circlegame";
import type { GamelibState } from "./board-games";
import * as checkers from "./checkers/rules";
import * as connect4 from "./connect4/rules";
import * as papersoccer from "./paper-soccer/rules";
import * as uttt from "./ultimate-tic-tac-toe/rules";
import type { ITTTState } from "./ittt";
import type { Game, GameUpdate } from "./shared/button-games";
import type { RPSState } from "./rps";
import type { TicTacToeState } from "./ttt";

/** Each game element kind's name in the metrics */
export const GAME_NAMES = new Map([
	["TTT", "tictactoe"],
	["CG", "circlegame"],
	["PS2", "papersoccer"],
	["UTTT", "ultimatetictactoe"],
	["C4", "connect4"],
	["CHK", "checkers"],
	["ITTT", "infinitetictactoe"],
	["BSG", "battleship"],
	["RPS", "rock_paper_scissors"],
	["CALC", "calculator"],
	["GOI", "goi"],
]);

const gaveUp = (reason: string) =>
	/gave up/.test(reason) || reason === "Other p. gave up";

/** How a game with this state ended; undefined while it goes on (or for games that don't end). */
const ENDS = new Map<string, (state: never) => GameEnd | undefined>([
	[
		"TTT",
		(s: TicTacToeState) => {
			if (s.mode === "canceled") return "canceled";
			if (s.mode !== "won" || !s.win) return undefined;
			if (s.win.player === "Tie") return "tie";
			return gaveUp(s.win.reason) ? "gave_up" : "won";
		},
	],
	[
		"CG",
		(s: CirclegameState) => {
			if (s.mode === "canceled") return "canceled";
			if (s.mode !== "playing" || !s.over) return undefined;
			if (s.over.winner === "Tie") return "tie";
			return gaveUp(s.over.reason) ? "gave_up" : "won";
		},
	],
	[
		"PS2",
		gamelib(papersoccer.papersoccer, (s) =>
			s.over && gaveUp(s.over.reason) ? "gave_up" : "won",
		),
	],
	[
		"UTTT",
		gamelib(uttt.ultimatetictactoe, (s) =>
			s.status.s === "winner"
				? gaveUp(s.status.reason)
					? "gave_up"
					: "won"
				: "tie",
		),
	],
	[
		"C4",
		gamelib(connect4.connect4, (s) =>
			s.status.s === "winner"
				? gaveUp(s.status.reason)
					? "gave_up"
					: "won"
				: "tie",
		),
	],
	[
		"CHK",
		gamelib(checkers.checkers, (s) =>
			s.status.s === "winner"
				? gaveUp(s.status.reason)
					? "gave_up"
					: "won"
				: "tie",
		),
	],
	[
		"ITTT",
		(s: ITTTState) => {
			if (s.kind === "canceled") return "canceled";
			if (s.kind !== "playing" || !s.over) return undefined;
			return s.over.winner === "Tie" ? "tie" : "won";
		},
	],
	[
		"BSG",
		(s: BattleshipGameState) => {
			if (s.phase === "canceled") return "canceled";
			if (s.phase !== "over" || !s.winner) return undefined;
			return gaveUp(s.winner.reason) ? "gave_up" : "won";
		},
	],
	[
		"RPS",
		(s: RPSState) => {
			if (!s.p1.choice || !s.p2?.choice) return undefined;
			return s.p1.choice === s.p2.choice ? "tie" : "won";
		},
	],
]);

function gamelib<T>(
	game: { checkGameOver(state: T): boolean },
	how: (state: T) => GameEnd,
): (s: GamelibState<T>) => GameEnd | undefined {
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

/**
 * The game with its endings counted: a press whose new state has ended a game that
 * hadn't, with the moves it took (the element's stage after the press).
 */
export function counted<S>(game: Game<S>): Game<S> {
	const end = ENDS.get(game.kind) as
		((s: S) => GameEnd | undefined) | undefined;
	if (!end) return game;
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
