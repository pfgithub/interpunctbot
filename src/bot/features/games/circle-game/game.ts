// The circle game: rows of 1 to 5 circles; players take circles from one row in turn, and
// whoever takes the last one wins.

import { playersLine, resultLine, turnLine } from "../shared/game-over";
import { boardMessage } from "../shared/board-view";
import { GAME_KINDS } from "../shared/kinds";
import { element, fixedText } from "../../../framework";
import {
	type Game,
	GAVE_UP_REASON,
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	buttonNameCodec,
	type GameUpdate,
	unsupported,
	markOf,
	otherMark,
} from "../shared/game";
import { gameButton, giveUpButton } from "../shared/buttons";
import {
	joining,
	over,
	seatOf,
	stagePress,
	stageView,
	turnOf,
	type Joining,
	type Lobby,
	type Stage,
	overStage,
} from "../shared/lobby";
import { buttonName, pairOf } from "../shared/button-names";
import { drawn } from "../shared/text";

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

const STYLE = { " ": "secondary", X: "primary", O: "accept" } as const;
/** The colour each player's taken circles show in (STYLE). */
const COLOR = { X: "🟦", O: "🟩" } as const;

export const circleGameLobby: Lobby<CircleGameState> = {
	title: (t) => t.games.circleGame.title,
	goal: (t) => t.games.circleGame.goal,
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

export const circleGame: Game<CircleGameState> = element({
	kind: GAME_KINDS.circlegame,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	// the game is posted for everyone: in the server's language
	render(state, ctx) {
		const t = ctx.guildT;
		const stage = stageOf(state);
		// stageView draws both
		if (state.mode === "joining" || state.mode === "canceled")
			return stageView(t, circleGameLobby, stage)!;
		const { X, O } = state.players;
		const status = state.over
			? resultLine(
					t,
					state.players[state.over.winner],
					state.over.reason,
					[X, O],
				)
			: turnLine(
					t,
					state.players[state.player],
					drawn(COLOR[state.player]),
				);
		const rows = state.lines.map((line, y) => {
			// a button takes that many circles: the first left untaken counts most
			const left = line.filter((c) => c === " ").length;
			return [
				...line.map((circle, x) =>
					gameButton(
						buttonName(TAKE, left - x, y),
						fixedText(circle === " " ? "​" + (left - x) : " "),
						STYLE[circle],
						{
							disabled:
								circle !== " " || state.over !== undefined,
						},
					),
				),
				...(y === 0 && !state.over ? [giveUpButton(t)] : []),
			];
		});
		return boardMessage(
			t,
			{
				title: circleGameLobby.title(t),
				status,
				players: playersLine(t, [
					{ mark: drawn(COLOR.X), id: X },
					{ mark: drawn(COLOR.O), id: O },
				]),
				hint: t.games.circleGame.hint,
			},
			stage,
			rows,
		);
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
		if (state.mode !== "playing" || state.over) return over(ctx.t);
		// a player may give up at any time, on their turn or not (anyone else is told
		// they're not in the game, below)
		const gaveUpBy = markOf(state.players, ctx.user.id);
		if (name === "give_up" && gaveUpBy)
			return {
				state: {
					...state,
					over: {
						winner: otherMark(gaveUpBy),
						reason: GAVE_UP_REASON,
						gaveUp: true,
					},
				},
			};
		const notYours = turnOf<CircleGameState>(
			ctx.t,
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
			return { state: { ...state, player: otherMark(state.player) } };
		}
		return unsupported(ctx.t);
	},
});

function stageOf(state: CircleGameState): Stage<CircleGameState> {
	if (state.mode === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.mode === "canceled") return { is: "canceled", by: state.by };
	if (!state.over) return { is: "playing" };
	return overStage(state, [state.players.X, state.players.O]);
}
