// Rock paper scissors: whoever starts it is player 1, and the first other member to pick
// (or the member they challenged) is player 2: picking is joining. Picks stay hidden until
// both players have picked, and nobody can change theirs. Before player 2 comes, the
// starter (or the member challenged) can cancel; at the end, Rematch posts a new game. It
// ignores the server's fun setting (as it always has).

import { keysOf } from "../../../../lib/safekeys";
import {
	absent,
	literal,
	object,
	oneOf,
	string,
	type Check,
	type Infer,
} from "../../../../db/stored-json";
import { GAME_KINDS } from "../shared/kinds";
import {
	button,
	container,
	element,
	joinText,
	layout,
	mention,
	reply,
	row,
	textBlock,
	type Catalog,
	type Ctx,
	type Element,
	type Text,
	type TextLike,
} from "../../../framework";
import { GAME_OPENED_BY, type GameUpdate } from "../shared/game";
import { resultLine } from "../shared/game-over";
import {
	canceledGame,
	canceledView,
	notInGame,
	rematch,
	rematchButton,
	whoCanCancel,
	type Lobby,
} from "../shared/lobby";
import { drawn } from "../shared/text";
import { plainOf } from "../../../framework";

type Choice = "rock" | "paper" | "scissors";
type Player = { id: string; choice: Choice | null };
/** As stored (the elements table): checked by STATE, then read as a stage by `stageOf`. */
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

const CHOICE = oneOf(literal("rock"), literal("paper"), literal("scissors"));
const PLAYER = object({ id: string }, { choice: CHOICE });
/** Player 2 has come: not canceled (only a game player 2 never came to is). */
const SEATED = object(
	{ p1: PLAYER, p2: PLAYER },
	{ invited: string, rematch: literal(true), canceled: absent },
);
/** Waiting for player 2, or canceled before they came: no rematch (only a finished game has one). */
const LOBBY = object(
	{ p1: PLAYER },
	{ invited: string, canceled: string, p2: absent, rematch: absent },
);
const STORED = oneOf(SEATED, LOBBY);
/** A stored player, as the game writes them: `choice` null until they pick. */
const storedPlayer = (p: Infer<typeof PLAYER>): Player => ({
	id: p.id,
	choice: p.choice ?? null,
});

/**
 * The stored state, checked (the framework reads every stored state through it): a row
 * that doesn't fit is a TypeError. A field left out reads as null, as the game writes it.
 */
const STATE: Check<RockPaperScissorsState> = (v, path, problems) => {
	const s = STORED(v, path, problems);
	if (!s) return undefined;
	return {
		p1: storedPlayer(s.p1),
		p2: s.p2 ? storedPlayer(s.p2) : null,
		...(s.invited !== undefined && { invited: s.invited }),
		...(s.canceled !== undefined && { canceled: s.canceled }),
		...(s.rematch && { rematch: s.rematch }),
	};
};

/** A player as read: `choice` null until they pick. */
type Seated = Player;
type Picked = { id: string; choice: Choice };

/** A stored game, as the stage it is at. */
type Stage =
	/** waiting for player 2 (player 1 may have picked already) */
	| { stage: "lobby"; p1: Seated; invited?: string }
	| { stage: "playing"; p1: Seated; p2: Seated }
	| { stage: "over"; p1: Picked; p2: Picked; rematchPosted: boolean }
	| { stage: "canceled"; by: string };

/** The stage a stored state is at. */
function stageOf(s: RockPaperScissorsState): Stage {
	if (s.canceled !== undefined) return { stage: "canceled", by: s.canceled };
	const { p1, p2 } = s;
	if (!p2)
		return {
			stage: "lobby",
			p1,
			...(s.invited !== undefined && { invited: s.invited }),
		};
	if (p1.choice && p2.choice)
		return {
			stage: "over",
			p1: { id: p1.id, choice: p1.choice },
			p2: { id: p2.id, choice: p2.choice },
			rematchPosted: s.rematch === true,
		};
	return { stage: "playing", p1, p2 };
}

/** Each pick's emoji and what it beats; its label and name are in the catalog. */
const CHOICES: {
	[c in Choice]: { emoji: string; beats: Choice };
} = {
	rock: { emoji: "🪨", beats: "scissors" },
	paper: { emoji: "📄", beats: "rock" },
	scissors: { emoji: "✂️", beats: "paper" },
};
const NAMES = keysOf(CHOICES);

const who = (id: string, ping = false) => mention({ user: id, ping });

export const rockPaperScissorsLobby: Lobby<RockPaperScissorsState> = {
	title: (t) => t.games.rockPaperScissors.title,
	goal: (t) => t.games.rockPaperScissors.goal,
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

/** A finished game's pick: its emoji and who picked it. */
const picked = (p: Picked): Text =>
	joinText([drawn(CHOICES[p.choice].emoji), who(p.id)], " ");

/** A player's line: who, and whether they picked (never what). */
const status = (t: Catalog, p: Seated, n: number): Text =>
	t.games.rockPaperScissors.player(n, who(p.id), p.choice != null);

/** Player 2's line in the lobby: nobody yet, or the member challenged. */
const waitingFor = (t: Catalog, invited: string | undefined): Text =>
	invited === undefined
		? t.games.rockPaperScissors.nobodyYet
		: t.games.rockPaperScissors.invited(who(invited, true));

/** The game, posted for everyone: in the server's language. */
function render(state: RockPaperScissorsState, ctx: Ctx) {
	const t = ctx.guildT;
	const r = t.games.rockPaperScissors;
	const game = stageOf(state);
	const l = rockPaperScissorsLobby;
	if (game.stage === "canceled") return canceledView(t, l, game.by);
	const title = textBlock(t.games.shared.heading(l.title(t)));
	if (game.stage === "over") {
		const { p1, p2 } = game;
		const picks = t.games.shared.small(
			t.games.result.versus(picked(p1), picked(p2)),
		);
		const [winner, loser] =
			CHOICES[p1.choice].beats === p2.choice ? [p1, p2] : [p2, p1];
		const result =
			p1.choice === p2.choice
				? r.tie(plainOf(r.choices[p1.choice].name))
				: resultLine(
						t,
						winner.id,
						r.beats(
							plainOf(r.choices[winner.choice].name),
							plainOf(r.choices[loser.choice].name),
						),
					);
		return layout<string>([
			container({}, [
				title,
				textBlock(result),
				textBlock(picks),
				...(game.rematchPosted
					? [textBlock(t.games.shared.rematchPosted)]
					: [row(rematchButton(t))]),
			]),
		]);
	}
	const second =
		game.stage === "lobby"
			? waitingFor(t, game.invited)
			: status(t, game.p2, 2);
	return layout<string>([
		container({}, [
			title,
			textBlock(joinText([status(t, game.p1, 1), second], "\n")),
			textBlock(r.hidden),
			row<string>(
				...NAMES.map((c) =>
					button<string>({
						label: r.choices[c].label,
						emoji: CHOICES[c].emoji,
						style: "secondary",
						on: c,
					}),
				),
				// player 2 hasn't come yet: the game can still be called off
				...(game.stage === "lobby"
					? [
							button<string>({
								label: t.games.lobby.cancel,
								style: "danger",
								on: "end",
							}),
						]
					: []),
			),
		]),
	]);
}

const privately = (text: TextLike): GameUpdate<RockPaperScissorsState> => ({
	response: reply(text, { visibility: "private" }),
});

const isChoice = (name: string): name is Choice =>
	NAMES.some((c) => c === name);

export const rockPaperScissors: Element<RockPaperScissorsState, string> =
	element<RockPaperScissorsState, string>({
		kind: GAME_KINDS.rock_paper_scissors,
		openedBy: GAME_OPENED_BY,
		state: STATE,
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
			const r = ctx.t.games.rockPaperScissors;
			const game = stageOf(state);
			if (game.stage === "canceled") return canceledGame(ctx.t);
			if (game.stage === "over") {
				if (name === "rematch" && !game.rematchPosted)
					return await rematch(ctx, {
						game: rockPaperScissors,
						lobby: rockPaperScissorsLobby,
						players: [game.p1.id, game.p2.id],
						pressed: { ...state, rematch: true },
					});
				return privately(ctx.t.games.shared.over);
			}
			if (name === "end") {
				if (game.stage === "playing") return privately(r.alreadyJoined);
				const seat = {
					host: game.p1.id,
					...(game.invited !== undefined && {
						invited: game.invited,
					}),
				};
				if (by !== seat.host && by !== seat.invited)
					return privately(whoCanCancel(ctx.t, seat));
				return {
					state: rockPaperScissorsLobby.canceled(
						{ host: game.p1.id },
						by,
					),
				};
			}
			if (!isChoice(name)) return {};
			const seated =
				game.stage === "lobby" ? [game.p1] : [game.p1, game.p2];
			const me = seated.find((p) => p.id === by);
			if (me) {
				if (me.choice)
					return privately(
						r.alreadyPicked(plainOf(r.choices[me.choice].name)),
					);
				// the stored player who pressed: their pick is all that changes
				const mine = state.p1.id === by ? "p1" : "p2";
				return {
					state: { ...state, [mine]: { id: by, choice: name } },
				};
			}
			if (game.stage === "playing")
				return notInGame(ctx.t, [game.p1.id, game.p2.id]);
			if (game.invited !== undefined && by !== game.invited)
				return privately(
					ctx.t.games.lobby.onlyInvitedJoins(
						who(game.p1.id),
						who(game.invited),
					),
				);
			return { state: { ...state, p2: { id: by, choice: name } } };
		},
	});
