// Rock paper scissors: whoever starts it is player 1, and the first other member to pick
// (or the member they challenged) is player 2: picking is joining. Picks stay hidden until
// both players have picked, and nobody can change theirs. Before player 2 comes, the
// starter (or the member challenged) can cancel; at the end, Rematch posts a new game. It
// ignores the server's fun setting (as it always has).

import { GAME_KINDS } from "../shared/kinds";
import {
	button,
	container,
	element,
	layout,
	md,
	mention,
	raw,
	reply,
	row,
	textBlock,
	type Ctx,
	type Element,
	type Text,
} from "../../../framework";
import type { GameUpdate } from "../shared/button-games";
import {
	canceledView,
	rematch,
	rematchButton,
	type Lobby,
} from "../shared/lobby";

type Choice = "rock" | "paper" | "scissors";
type Player = { id: string; choice: Choice | null };
export type RockPaperScissorsState = {
	p1: Player;
	p2: Player | null;
	/** the member player 1 challenged: only they can be player 2 */
	invited?: string;
	/** closed before player 2 came, by this member */
	canceled?: string;
	/** a rematch was posted */
	rematch?: true;
};

const CHOICES: {
	[c in Choice]: { label: string; emoji: string; beats: Choice };
} = {
	rock: { label: "Rock", emoji: "🪨", beats: "scissors" },
	paper: { label: "Paper", emoji: "📄", beats: "rock" },
	scissors: { label: "Scissors", emoji: "✂️", beats: "paper" },
};
const NAMES = Object.keys(CHOICES) as Choice[];

const who = (id: string, ping = false) => mention({ user: id, ping });

export const rockPaperScissorsLobby: Lobby<RockPaperScissorsState> = {
	title: "Rock Paper Scissors",
	goal: "Rock beats scissors, scissors beat paper, paper beats rock.",
	forTwo: true,
	open: (seat) => ({
		p1: { id: seat.host, choice: null },
		p2: null,
		...(seat.invited !== undefined && { invited: seat.invited }),
	}),
	begin: (host, guest) => ({
		p1: { id: host, choice: null },
		p2: { id: guest, choice: null },
	}),
	canceled: (seat, by) => ({
		p1: { id: seat.host, choice: null },
		p2: null,
		canceled: by,
	}),
};

function status(
	state: RockPaperScissorsState,
	p: Player | null,
	n: number,
): Text {
	if (!p)
		return state.invited === undefined
			? raw(`Player ${n}: nobody yet. Pick to join.`)
			: md`Player ${n}: ${who(state.invited, true)}, pick to join.`;
	return md`Player ${n}: ${who(p.id)}, ${p.choice ? "has picked" : "has not picked yet"}`;
}

function render(state: RockPaperScissorsState) {
	const { p1, p2 } = state;
	const l = rockPaperScissorsLobby;
	if (state.canceled !== undefined) return canceledView(l, state.canceled);
	const title = textBlock(md`### ${l.title}`);
	if (p1.choice && p2?.choice) {
		const picks = md`${who(p1.id)} picked ${p1.choice}. ${who(p2.id)} picked ${p2.choice}.`;
		const result =
			p1.choice === p2.choice
				? raw("It's a tie.")
				: CHOICES[p1.choice].beats === p2.choice
					? md`${who(p1.id)} wins: ${p1.choice} beats ${p2.choice}.`
					: md`${who(p2.id)} wins: ${p2.choice} beats ${p1.choice}.`;
		return layout<string>([
			container({}, [
				title,
				textBlock(result),
				textBlock(picks),
				...(state.rematch ? [] : [row(rematchButton())]),
			]),
		]);
	}
	return layout<string>([
		container({}, [
			title,
			textBlock(md`${status(state, p1, 1)}\n${status(state, p2, 2)}`),
			textBlock(
				raw("-# Picks stay hidden until both players have picked."),
			),
			row<string>(
				...NAMES.map((c) =>
					button<string>({
						label: CHOICES[c].label,
						emoji: CHOICES[c].emoji,
						style: "secondary",
						on: c,
					}),
				),
				...(p2
					? []
					: [
							button<string>({
								label: "Cancel",
								style: "danger",
								on: "end",
							}),
						]),
			),
		]),
	]);
}

const privately = (
	text: string | Text,
): GameUpdate<RockPaperScissorsState> => ({
	response: reply(text, { visibility: "private" }),
});

const isChoice = (name: string): name is Choice =>
	NAMES.some((c) => c === name);

export const rockPaperScissors: Element<RockPaperScissorsState, string> =
	element<RockPaperScissorsState, string>({
		kind: GAME_KINDS.rock_paper_scissors,
		encode: (name) => [name],
		decode: ([name]) =>
			name !== undefined &&
			(isChoice(name) || name === "end" || name === "rematch")
				? name
				: undefined,
		render,
		async update(
			state,
			name,
			ctx: Ctx,
		): Promise<GameUpdate<RockPaperScissorsState>> {
			const by = ctx.user.id;
			const { p1, p2 } = state;
			if (state.canceled !== undefined)
				return privately("This game was canceled.");
			if (p1.choice && p2?.choice) {
				if (name === "rematch" && !state.rematch)
					return await rematch(ctx, {
						game: rockPaperScissors,
						lobby: rockPaperScissorsLobby,
						players: [p1.id, p2.id],
						pressed: { ...state, rematch: true },
					});
				return privately("This game is over.");
			}
			if (name === "end") {
				if (p2) return privately("Someone already joined this game.");
				if (by !== p1.id && by !== state.invited)
					return privately(md`Only ${who(p1.id)} can cancel.`);
				return {
					state: rockPaperScissorsLobby.canceled({ host: p1.id }, by),
				};
			}
			if (!isChoice(name)) return {};
			for (const p of [p1, p2])
				if (p?.id === by) {
					if (p.choice != null)
						return privately(
							md`You already picked ${p.choice}. Picks can't be changed.`,
						);
					p.choice = name;
					return { state };
				}
			if (p2 != null)
				return privately("There are already two players in this game.");
			if (state.invited !== undefined && by !== state.invited)
				return privately(
					md`${who(p1.id)} challenged ${who(state.invited)}, so only they can join.`,
				);
			return { state: { ...state, p2: { id: by, choice: name } } };
		},
	});
