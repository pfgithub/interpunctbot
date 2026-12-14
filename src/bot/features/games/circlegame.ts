// The circle game: rows of 1 to 5 circles; players take circles from one row in turn, and
// whoever takes the last one wins.

import { element } from "../../framework";
import {
	GAME_USAGE,
	board,
	btn,
	err,
	names,
	playAgainstYourself,
	type GameUpdate,
} from "./shared/button-games";

type Circle = "O" | "X" | " ";
export type CirclegameState =
	| { mode: "joining"; initiator: string }
	| {
			mode: "playing";
			over?: { winner: "O" | "X" | "Tie"; reason: string };
			lines: Circle[][];
			player: "O" | "X";
			players: { O: string; X: string };
	  }
	| { mode: "canceled" };

const other = (player: "X" | "O"): "X" | "O" => (player === "X" ? "O" : "X");
const STYLE = { " ": "secondary", X: "primary", O: "accept" } as const;

export const circleGame = element<CirclegameState, string>({
	kind: "CG",
	usageKey: GAME_USAGE,
	...names,
	render(state) {
		if (state.mode === "joining")
			return board(
				"<@" + state.initiator + "> is starting a circle game",
				[
					[
						btn("join", "Join Game", "accept"),
						btn("end", "Cancel", "deny"),
					],
				],
			);
		if (state.mode === "canceled") return board("Canceled game.", []);
		const content = !state.over
			? "It's your turn <@" +
				state.players[state.player] +
				">\nTry to be the last player to take a circle."
			: (state.over.winner === "Tie"
					? "There was a tie. (" + state.over.reason + "). "
					: "<@" + state.players[state.over.winner] + "> won!") +
				" (" +
				state.over.reason +
				"). Players: <@" +
				state.players.X +
				">, <@" +
				state.players.O +
				">";
		return board(
			content,
			state.lines.map((line, y) => {
				// a button takes that many circles: the first left untaken counts most
				const left = line.filter((c) => c === " ").length;
				return [
					...line.map((circle, x) =>
						btn(
							"C," + (left - x) + "," + y,
							circle === " " ? "​" + (left - x) : " ",
							STYLE[circle],
							{ disabled: circle !== " " },
						),
					),
					...(y === 0 && !state.over
						? [btn("give_up", "Give Up", "deny")]
						: []),
				];
			}),
		);
	},
	async update(state, name, ctx): Promise<GameUpdate<CirclegameState>> {
		const by = ctx.user.id;
		if (state.mode === "joining") {
			if (name === "join" || name === "join_anyway") {
				if (name !== "join_anyway" && by === state.initiator)
					return await playAgainstYourself(circleGame, state, ctx);
				return {
					state: {
						mode: "playing",
						lines: [
							[" "],
							[" ", " "],
							[" ", " ", " "],
							[" ", " ", " ", " "],
							[" ", " ", " ", " ", " "],
						],
						player: "X",
						players: { X: state.initiator, O: by },
					},
				};
			}
			if (name === "end") {
				if (by !== state.initiator)
					return err("Only <@" + state.initiator + "> can cancel.");
				return { state: { mode: "canceled" } };
			}
			return err("Error! Unsupported " + name);
		}
		if (state.mode === "canceled") return err("This game was not started.");
		if (state.over) return err("This game is over.");
		if (by !== state.players[state.player]) {
			if (state.players.X !== by && state.players.O !== by)
				return err("You're not in this game");
			return err("It's not your turn");
		}
		if (name.startsWith("C,")) {
			// the C buttons' custom_ids are "C,<take>,<line>", for a line of the game
			const [, take, y] = name.split(",").map(Number);
			const line = state.lines[y!]!;
			const end = line.lastIndexOf(" ") + 1;
			for (let i = Math.max(0, end - take!); i < end; i++)
				line[i] = state.player;
			if (state.lines.every((l) => l.lastIndexOf(" ") === -1))
				return {
					state: {
						...state,
						over: {
							winner: state.player,
							reason: "Took the last circle",
						},
					},
				};
			return { state: { ...state, player: other(state.player) } };
		}
		if (name === "give_up")
			return {
				state: {
					...state,
					over: {
						winner: other(state.player),
						reason: "Other player gave up.",
					},
				},
			};
		return err("Error! Unsupported " + name);
	},
});

export const newCircleGame = (author: string): CirclegameState => ({
	mode: "joining",
	initiator: author,
});
