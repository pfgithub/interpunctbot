// The circle game: rows of 1 to 5 circles; players take circles from one row in turn, and
// whoever takes the last one wins.

import { gameOverLine } from "../shared/game-over";
import { GAME_KINDS } from "../shared/kinds";
import { element, type Element } from "../../../framework";
import {
	GAVE_UP_REASON,
	GAME_USAGE_KEY,
	buttonNameCodec,
	gameMessage,
	type GameUpdate,
} from "../shared/game";
import { gameButton, giveUpButton } from "../shared/buttons";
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
import { buttonName, pairOf } from "../shared/button-names";

/** A circle's button: "C,<how many it takes>,<line>". */
const TAKE = "C";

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
		const { X, O } = state.players;
		const content = state.over
			? gameOverLine(
					state.players[state.over.winner],
					state.over.reason,
					[{ id: X }, { id: O }],
				)
			: `It's your turn <@${state.players[state.player]}>\nTry to be the last player to take a circle.`;
		const rows = state.lines.map((line, y) => {
			// a button takes that many circles: the first left untaken counts most
			const left = line.filter((c) => c === " ").length;
			return [
				...line.map((circle, x) =>
					gameButton(
						buttonName(TAKE, left - x, y),
						circle === " " ? "​" + (left - x) : " ",
						STYLE[circle],
						{ disabled: circle !== " " },
					),
				),
				...(y === 0 && !state.over ? [giveUpButton()] : []),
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
		// a player may give up at any time, on their turn or not (anyone else is told
		// they're not in the game, below)
		const gaveUpBy = (["X", "O"] as const).find(
			(p) => state.players[p] === ctx.user.id,
		);
		if (name === "give_up" && gaveUpBy)
			return {
				state: {
					...state,
					over: {
						winner: gaveUpBy === "X" ? "O" : "X",
						reason: GAVE_UP_REASON,
						gaveUp: true,
					},
				},
			};
		const notYours = turnOf<CircleGameState>(
			[state.players.X, state.players.O],
			state.players[state.player],
			ctx.user.id,
		);
		if (notYours) return notYours;
		const pressed = pairOf(name, TAKE);
		const line = pressed && state.lines[pressed[1]];
		if (pressed && line) {
			const [take] = pressed;
			const end = line.lastIndexOf(" ") + 1;
			for (let i = Math.max(0, end - take); i < end; i++)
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
		return unsupported();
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
