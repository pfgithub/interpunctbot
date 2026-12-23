// The circle game: rows of 1 to 5 circles; players take circles from one row in turn, and
// whoever takes the last one wins.

import { playersLine, resultLine, turnLine } from "../shared/game-over";
import { boardMessage } from "../shared/board-view";
import { GAME_KINDS } from "../shared/kinds";
import { element, fixedText } from "../../../framework";
import {
	type Game,
	GAME_ACCENT,
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	buttonNameCodec,
	giveUpMenu,
	type GameUpdate,
	notDrawn,
	markOfSeat,
	seatOfMark,
	otherMark,
} from "../shared/game";
import { gameButton } from "../shared/buttons";
import {
	forfeitPress,
	joining,
	over,
	seatOf,
	stagePress,
	stageView,
	turnOf,
	type Joining,
	type SharedLobby,
	type Stage,
	canceledStage,
	lobbyRules,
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
				/** the other player gave up, or stopped playing */
				gaveUp?: true;
			};
			/** when the last move was made, or the game began (ms; unset in games stored before) */
			moved?: number;
			lines: Circle[][];
			player: "O" | "X";
			players: { O: string; X: string };
			/** a rematch was posted: the link to it (true: posted before links were kept) */
			rematch?: true | string;
	  }
	| { mode: "canceled"; by?: string; expired?: true; reposted?: string };

const STYLE = { " ": "secondary", X: "primary", O: "accept" } as const;
/** The colour each player's taken circles show in (STYLE). */
const COLOR = { X: "🟦", O: "🟩" } as const;
/** The bar's colour while it's each player's move. */
const ACCENT = { X: GAME_ACCENT.blue, O: GAME_ACCENT.green } as const;

export const circleGameLobby: SharedLobby<CircleGameState> = {
	title: (t) => t.games.circleGame.title,
	goal: (t) => t.games.circleGame.goal,
	rules: (t) => t.games.circleGame.rules,
	open: (seat) => ({
		mode: "joining",
		...joining(seat),
	}),
	begin: (host, guest, ctx) => ({
		mode: "playing",
		moved: ctx.now(),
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
	expired: () => ({ mode: "canceled", expired: true }),
};

export const circleGame: Game<CircleGameState> = element({
	kind: GAME_KINDS.circlegame,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	// the game is posted for everyone: in the server's language
	render(state, ctx) {
		const t = ctx.guildT;
		const stage = circleGameStage(state);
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
				...(y === 0 && !state.over ? [giveUpMenu(t)] : []),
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
				...(state.moved !== undefined && { moved: state.moved }),
				...(!state.over && { turnColor: ACCENT[state.player] }),
				won: true,
				rules: lobbyRules(t, circleGameLobby),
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
			stage: circleGameStage(state),
			name,
		});
		if (shared) return shared;
		if (state.mode !== "playing" || state.over) return over(ctx.t);
		const turns = {
			kind: circleGame.kind,
			players: [state.players.X, state.players.O] as const,
			turn: state.players[state.player],
			...(state.moved !== undefined && { moved: state.moved }),
		};
		const forfeited = await forfeitPress<CircleGameState>(ctx, name, {
			...turns,
			seat: seatOfMark(state.player),
			end: (winner, reason) => ({
				...state,
				over: {
					winner: markOfSeat(winner),
					reason,
					gaveUp: true,
				},
			}),
		});
		if (forfeited) return forfeited;
		const notYours = await turnOf<CircleGameState>(ctx, turns, ctx.user.id);
		if (notYours) return notYours;
		state.moved = ctx.now();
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
		notDrawn(name);
	},
});

export function circleGameStage(
	state: CircleGameState,
): Stage<CircleGameState> {
	if (state.mode === "joining") return { is: "joining", seat: seatOf(state) };
	if (state.mode === "canceled") return canceledStage(state);
	if (!state.over) return { is: "playing" };
	return overStage(state, [state.players.X, state.players.O]);
}
