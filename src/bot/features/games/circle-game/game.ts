// The circle game: rows of 1 to 5 circles; players take circles from one row in turn, and
// whoever takes the last one wins.

import { GAME_KINDS } from "../shared/kinds";
import { element, type Element } from "../../../framework";
import {
	GAME_USAGE_KEY,
	buttonNameCodec,
	gameMessage,
	type GameUpdate,
} from "../shared/game";
import { gameButton } from "../shared/buttons";
import {
	finishedRows,
	joining,
	over,
	seatOf,
	stagePress,
	stageView,
	turnOf,
	unsupported,
	type Joining,
	type Lobby,
	type Stage,
} from "../shared/lobby";

type Circle = "O" | "X" | " ";
export type CircleGameState =
	| ({ mode: "joining" } & Joining)
	| {
			mode: "playing";
			over?: {
				winner: "O" | "X";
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

export const circleGameLobby: Lobby<CircleGameState> = {
	title: "Circle Game",
	goal: "Take circles from one row in turn. Whoever takes the last one wins.",
	open: (seat) => ({
		mode: "joining",
		...joining(seat),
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

export const circleGame: Element<CircleGameState, string> = element<
	CircleGameState,
	string
>({
	kind: GAME_KINDS.circlegame,
	usageKey: GAME_USAGE_KEY,
	...buttonNameCodec,
	render(state) {
		const stage = stageOf(state);
		// stageView draws both
		if (state.mode === "joining" || state.mode === "canceled")
			return stageView(circleGameLobby, stage)!;
		const content = !state.over
			? "It's your turn <@" +
				state.players[state.player] +
				">\nTry to be the last player to take a circle."
			: "<@" +
				state.players[state.over.winner] +
				"> won! (" +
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
					gameButton(
						"C," + (left - x) + "," + y,
						circle === " " ? "​" + (left - x) : " ",
						STYLE[circle],
						{ disabled: circle !== " " },
					),
				),
				...(y === 0 && !state.over
					? [gameButton("give_up", "Give Up", "deny")]
					: []),
			];
		});
		return gameMessage(content, finishedRows(stage, rows));
	},
	async update(state, name, ctx): Promise<GameUpdate<CircleGameState>> {
		const shared = await stagePress(ctx, {
			game: circleGame,
			lobby: circleGameLobby,
			state,
			stage: stageOf(state),
			name,
		});
		if (shared) return shared;
		if (state.mode !== "playing" || state.over) return over();
		const notYours = turnOf<CircleGameState>(
			[state.players.X, state.players.O],
			state.players[state.player],
			ctx.user.id,
		);
		if (notYours) return notYours;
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
		return unsupported(name);
	},
});

function stageOf(state: CircleGameState): Stage<CircleGameState> {
	if (state.mode === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.mode === "canceled") return { is: "canceled", by: state.by };
	if (!state.over) return { is: "playing" };
	return {
		is: "over",
		players: [state.players.X, state.players.O],
		rematched: state.rematch === true,
		pressed: () => ({ ...state, rematch: true }),
	};
}
