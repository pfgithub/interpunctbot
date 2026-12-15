// The circle game: rows of 1 to 5 circles; players take circles from one row in turn, and
// whoever takes the last one wins.

import { element, type Element } from "../../framework";
import {
	GAME_USAGE,
	board,
	btn,
	err,
	names,
	type GameUpdate,
} from "./shared/button-games";
import {
	canceledView,
	lobbyPress,
	lobbyView,
	rematch,
	withRematch,
	type Lobby,
} from "./shared/lobby";

type Circle = "O" | "X" | " ";
export type CirclegameState =
	| { mode: "joining"; initiator: string; invited?: string }
	| {
			mode: "playing";
			over?: {
				winner: "O" | "X" | "Tie";
				reason: string;
				/** the other player gave up */
				gaveUp?: true;
			};
			lines: Circle[][];
			player: "O" | "X";
			players: { O: string; X: string };
			/** a rematch was posted */
			rematch?: true;
	  }
	| { mode: "canceled"; by?: string };

const other = (player: "X" | "O"): "X" | "O" => (player === "X" ? "O" : "X");
const STYLE = { " ": "secondary", X: "primary", O: "accept" } as const;

export const circleGameLobby: Lobby<CirclegameState> = {
	title: "Circle Game",
	goal: "Take circles from one row in turn. Whoever takes the last one wins.",
	open: (seat) => ({
		mode: "joining",
		initiator: seat.host,
		...(seat.invited !== undefined && { invited: seat.invited }),
	}),
	begin: (host, guest) => ({
		mode: "playing",
		lines: [
			[" "],
			[" ", " "],
			[" ", " ", " "],
			[" ", " ", " ", " "],
			[" ", " ", " ", " ", " "],
		],
		player: "X",
		players: { X: host, O: guest },
	}),
	canceled: (_, by) => ({ mode: "canceled", by }),
};

export const circleGame: Element<CirclegameState, string> = element<
	CirclegameState,
	string
>({
	kind: "CG",
	usageKey: GAME_USAGE,
	...names,
	render(state) {
		if (state.mode === "joining")
			return lobbyView(circleGameLobby, {
				host: state.initiator,
				invited: state.invited,
			});
		if (state.mode === "canceled")
			return canceledView(circleGameLobby, state.by);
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
		const rows = state.lines.map((line, y) => {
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
		});
		return board(
			content,
			state.over && !state.rematch ? withRematch(rows) : rows,
		);
	},
	async update(state, name, ctx): Promise<GameUpdate<CirclegameState>> {
		const by = ctx.user.id;
		if (state.mode === "joining")
			return (
				(await lobbyPress(
					circleGame,
					circleGameLobby,
					state,
					{ host: state.initiator, invited: state.invited },
					name,
					ctx,
				)) ?? err("Error! Unsupported " + name)
			);
		if (state.mode === "canceled") return err("This game was not started.");
		if (state.over) {
			if (name === "rematch" && !state.rematch)
				return await rematch(
					circleGame,
					circleGameLobby,
					[state.players.X, state.players.O],
					{ ...state, rematch: true },
					ctx,
				);
			return err("This game is over.");
		}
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
						gaveUp: true,
					},
				},
			};
		return err("Error! Unsupported " + name);
	},
});
