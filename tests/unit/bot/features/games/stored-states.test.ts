// Stored states of rock paper scissors, the calculator and board games in progress, as rows
// already in the database hold them: each renders and answers presses.

import { describe, expect, it } from "vitest";
import {
	rockPaperScissors,
	type RockPaperScissorsState,
} from "../../../../../src/bot/features/games/rock-paper-scissors/game";
import {
	calculator,
	type CalculatorState,
} from "../../../../../src/bot/features/games/calculator/game";
import { testCtx } from "../../../helpers/test-ctx";
import type { Game } from "../../../../../src/bot/features/games/shared/game";
import { ticTacToe } from "../../../../../src/bot/features/games/tic-tac-toe/game";
import { circleGame } from "../../../../../src/bot/features/games/circle-game/game";
import { infiniteTicTacToe } from "../../../../../src/bot/features/games/infinite-tic-tac-toe/game";
import { connectFour } from "../../../../../src/bot/features/games/connect-four/game";
import { connectFourRules } from "../../../../../src/bot/features/games/connect-four/rules";

const A = "100";
const B = "200";
const C = "300";

/** Stored rows of every stage, as the game writes them (JSON: no undefined keys). */
const RPS_ROWS = {
	open: { p1: { id: A, choice: null }, p2: null },
	challenge: { p1: { id: A, choice: null }, p2: null, invited: B },
	"player 1 picked": { p1: { id: A, choice: "rock" }, p2: null },
	playing: {
		p1: { id: A, choice: "rock" },
		p2: { id: B, choice: null },
	},
	over: {
		p1: { id: A, choice: "rock" },
		p2: { id: B, choice: "scissors" },
	},
	"over, rematch posted": {
		p1: { id: A, choice: "paper" },
		p2: { id: B, choice: "paper" },
		rematch: true,
	},
	canceled: { p1: { id: A, choice: null }, p2: null, canceled: B },
} satisfies { [name: string]: RockPaperScissorsState };

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe("rock paper scissors' stored rows", () => {
	it("render as they always have", () => {
		const rendered = Object.fromEntries(
			Object.entries(RPS_ROWS).map(([name, row]) => [
				name,
				rockPaperScissors.render(copy(row), testCtx()),
			]),
		);
		expect(rendered).toMatchSnapshot();
	});

	it("answer presses as they always have", async () => {
		const press = async (
			row: keyof typeof RPS_ROWS,
			name: string,
			by: string,
		) => {
			const r = await rockPaperScissors.update(
				copy<RockPaperScissorsState>(RPS_ROWS[row]),
				name,
				testCtx({ userId: by }),
			);
			return "state" in r ? { state: r.state } : r;
		};
		expect({
			"open, B picks": await press("open", "paper", B),
			"challenge, C picks": await press("challenge", "paper", C),
			"challenge, B picks": await press("challenge", "paper", B),
			"picked, A picks again": await press("player 1 picked", "rock", A),
			"playing, B picks": await press("playing", "paper", B),
			"playing, C picks": await press("playing", "paper", C),
			"playing, cancel": await press("playing", "end", A),
			"open, B cancels": await press("open", "end", B),
			"challenge, B cancels": await press("challenge", "end", B),
			"over, a pick": await press("over", "rock", A),
			"canceled, a pick": await press("canceled", "rock", A),
		}).toMatchSnapshot();
	});
});

/** Stored calculator rows, the oldest without a player. */
const CALCULATOR_ROWS: { [name: string]: CalculatorState } = {
	"no player (posted before the check)": { current: "12" },
	typing: { player: A, current: "" },
	"after an operator": {
		player: A,
		current: "3",
		previous: { operation: "+", number: "12" },
	},
	"after =": {
		player: A,
		current: "15",
		before_eq: { operation: "+", lhs: "12", number: "3" },
	},
	"after = then an operator": {
		player: A,
		current: "",
		previous: { operation: "×", number: "15" },
		before_eq: { operation: "+", lhs: "12", number: "3" },
	},
};

describe("the calculator's stored rows", () => {
	it("render as they always have", () => {
		const rendered = Object.fromEntries(
			Object.entries(CALCULATOR_ROWS).map(([name, row]) => [
				name,
				calculator.render(copy(row), testCtx()),
			]),
		);
		expect(rendered).toMatchSnapshot();
	});

	it("answer presses as they always have", async () => {
		const out: { [key: string]: unknown } = {};
		for (const [name, row] of Object.entries(CALCULATOR_ROWS))
			for (const press of [
				"eq",
				"bksp",
				"O,-",
				"I,4",
				"negative",
				"ac",
			]) {
				const r = await calculator.update(
					copy(row),
					press,
					testCtx({ userId: A }),
				);
				out[`${name}: ${press}`] = "state" in r ? r.state : r;
			}
		out["someone else's press"] = await calculator.update(
			copy(CALCULATOR_ROWS.typing!),
			"I,1",
			testCtx({ userId: B }),
		);
		expect(out).toMatchSnapshot();
	});
});

/**
 * Games in progress as rows already in the database hold them, written before the boards
 * were drawn in a box with whose turn it is: each draws the new board and plays on.
 */
const IN_PROGRESS: {
	[name: string]: { game: Game<any>; state: unknown; move: string };
} = {
	"tic tac toe, X to move": {
		game: ticTacToe,
		state: {
			mode: "playing",
			board: {
				grid: [
					["X", " ", " "],
					[" ", "O", " "],
					[" ", " ", " "],
				],
			},
			player: "X",
			players: { X: A, O: B },
		},
		move: "T,2,2",
	},
	"tic tac toe, won with the reason as stored": {
		game: ticTacToe,
		state: {
			mode: "won",
			board: {
				grid: [
					["X", "X", "X"],
					["O", "O", " "],
					[" ", " ", " "],
				],
			},
			player: "X",
			players: { X: A, O: B },
			win: { player: "X", reason: "Three in a row" },
		},
		move: "T,2,2",
	},
	"circle game, given up before gaveUp was stored": {
		game: circleGame,
		state: {
			mode: "playing",
			lines: [[" "], ["X", " "]],
			player: "O",
			players: { X: A, O: B },
			over: { winner: "X", reason: "Other player gave up" },
		},
		move: "C,1,0",
	},
	"circle game, O to move": {
		game: circleGame,
		state: {
			mode: "playing",
			lines: [[" "], ["X", " "], [" ", " ", " "]],
			player: "O",
			players: { X: A, O: B },
		},
		move: "C,1,0",
	},
	"infinite tic tac toe, O to move": {
		game: infiniteTicTacToe,
		state: {
			kind: "playing",
			board: { "0|0": "X" },
			center: [0, 0],
			turn: "O",
			players: { X: A, O: B },
		},
		move: "TILE,1,0",
	},
	"connect 4, yellow to move": {
		game: connectFour,
		state: {
			mode: "playing",
			state: (() => {
				const s = connectFourRules.setup([{ id: A }, { id: B }]);
				return connectFourRules
					.moves(s)
					.find((m) => m.button === "4⃣")!
					.apply(s);
			})(),
		},
		move: "E,1️⃣",
	},
};

describe("games in progress, as stored", () => {
	it("draw the board in a box with whose turn it is, or how it ended", () => {
		const rendered = Object.fromEntries(
			Object.entries(IN_PROGRESS).map(([name, { game, state }]) => [
				name,
				game.render(copy(state), testCtx()),
			]),
		);
		expect(rendered).toMatchSnapshot();
	});

	it("play on: the player to move moves, the other is told to wait", async () => {
		const out: { [key: string]: unknown } = {};
		for (const [name, { game, state, move }] of Object.entries(
			IN_PROGRESS,
		)) {
			const turn =
				JSON.stringify(state).includes('"turn":"O"') ||
				JSON.stringify(state).includes('"player":"O"') ||
				name.includes("yellow")
					? B
					: A;
			const other = turn === A ? B : A;
			const r = await game.update(
				copy(state),
				move,
				testCtx({ userId: turn }),
			);
			out[`${name}: the player to move`] =
				"state" in r && r.state !== undefined ? "moved" : r;
			out[`${name}: the other player`] = await game.update(
				copy(state),
				move,
				testCtx({ userId: other }),
			);
		}
		expect(out).toMatchSnapshot();
	});
});
