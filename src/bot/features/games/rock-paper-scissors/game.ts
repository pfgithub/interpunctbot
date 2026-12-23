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
	number,
	string,
	type Check,
	type Infer,
} from "../../../../db/stored-json";
import { GAME_KINDS } from "../shared/kinds";
import {
	button,
	container,
	element,
	fail,
	joinText,
	layout,
	mention,
	reply,
	row,
	slashMention,
	textBlock,
	timestamp,
	type Catalog,
	type Ctx,
	type Element,
	type Text,
	type TextLike,
} from "../../../framework";
import {
	GAME_OPENED_BY,
	GAME_ACCENT,
	notDrawn,
	type GameUpdate,
} from "../shared/game";
import { resultLine } from "../shared/game-over";
import {
	LOBBY_MS,
	finishedRows,
	lobbyRules,
	notInGame,
	rematch,
	stagePress,
	stageView,
	whoCanCancel,
	type Rematched,
	type Seat,
	type SharedLobby,
	type Stage as SharedStage,
} from "../shared/lobby";
import { drawn } from "../shared/text";

type Choice = "rock" | "paper" | "scissors";
type Player = { id: string; choice: Choice | null };
/** As stored (the elements table): checked by STATE, then read as a stage by `stageOf`. */
export type RockPaperScissorsState = {
	p1: Player;
	p2: Player | null;
	/** the member player 1 challenged: only they can be player 2 */
	invited?: string;
	/** when the lobby opened (ms; unset in games stored before): it closes LOBBY_MS later */
	opened?: number;
	/** closed before player 2 came, by this member */
	canceled?: string;
	/** closed because nobody came in time */
	expired?: true;
	/** closed, then Post again pressed: the link to the new game */
	reposted?: string;
	/** a rematch was posted: the link to it (true: posted before links were kept) */
	rematch?: true | string;
};

const CHOICE = oneOf(literal("rock"), literal("paper"), literal("scissors"));
const PLAYER = object({ id: string }, { choice: CHOICE });
/** Player 2 has come: not canceled (only a game player 2 never came to is). */
const SEATED = object(
	{ p1: PLAYER, p2: PLAYER },
	{
		invited: string,
		rematch: oneOf(literal(true), string),
		canceled: absent,
	},
);
/** Waiting for player 2, or canceled before they came: no rematch (only a finished game has one). */
const LOBBY = object(
	{ p1: PLAYER },
	{
		invited: string,
		opened: number,
		canceled: string,
		expired: literal(true),
		reposted: string,
		p2: absent,
		rematch: absent,
	},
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
		...("opened" in s && s.opened !== undefined && { opened: s.opened }),
		...(s.canceled !== undefined && { canceled: s.canceled }),
		...("expired" in s && s.expired && { expired: s.expired }),
		...("reposted" in s &&
			s.reposted !== undefined && { reposted: s.reposted }),
		...("rematch" in s &&
			s.rematch !== undefined && { rematch: s.rematch }),
	};
};

/** A player as read: `choice` null until they pick. */
type Seated = Player;
type Picked = { id: string; choice: Choice };

/** A stored game, as the stage it is at. */
type Stage =
	/** waiting for player 2 (player 1 may have picked already) */
	| { stage: "lobby"; p1: Seated; invited?: string; opened?: number }
	| { stage: "playing"; p1: Seated; p2: Seated }
	| { stage: "over"; p1: Picked; p2: Picked; rematched: Rematched }
	| { stage: "canceled" };

/** The stage a stored state is at. */
function stageOf(s: RockPaperScissorsState): Stage {
	if (s.canceled !== undefined || s.expired) return { stage: "canceled" };
	const { p1, p2 } = s;
	if (!p2)
		return {
			stage: "lobby",
			p1,
			...(s.invited !== undefined && { invited: s.invited }),
			...(s.opened !== undefined && { opened: s.opened }),
		};
	if (p1.choice && p2.choice)
		return {
			stage: "over",
			p1: { id: p1.id, choice: p1.choice },
			p2: { id: p2.id, choice: p2.choice },
			rematched: s.rematch ?? false,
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

export const rockPaperScissorsLobby: SharedLobby<RockPaperScissorsState> = {
	title: (t) => t.games.rockPaperScissors.title,
	goal: (t) => t.games.rockPaperScissors.goal,
	rules: (t) => t.games.rockPaperScissors.rules,
	forTwo: true,
	open: (seat) => ({
		p1: { id: seat.host, choice: null },
		p2: null,
		...(seat.invited !== undefined && { invited: seat.invited }),
		...(seat.opened !== undefined && { opened: seat.opened }),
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
	expired: (seat) => ({
		p1: { id: seat.host, choice: null },
		p2: null,
		expired: true,
	}),
};

/** The game as the shared lobby sees it (shared/lobby.ts Stage). */
export function rockPaperScissorsStage(
	state: RockPaperScissorsState,
): SharedStage<RockPaperScissorsState> {
	const game = stageOf(state);
	switch (game.stage) {
		case "canceled":
			return {
				is: "canceled",
				...(state.canceled !== undefined && { by: state.canceled }),
				...(state.expired && { expired: true }),
				...(state.reposted !== undefined && {
					reposted: state.reposted,
				}),
				repost: (link) => ({ ...state, reposted: link }),
			};
		case "lobby":
			return { is: "joining", seat: seatOfLobby(game) };
		case "playing":
			return { is: "playing" };
		case "over":
			return {
				is: "over",
				players: [game.p1.id, game.p2.id],
				rematched: game.rematched,
				pressed: (link) => ({ ...state, rematch: link }),
			};
	}
}

/** The lobby's seat: player 1, whom they challenged, and when it opened. */
const seatOfLobby = (game: Extract<Stage, { stage: "lobby" }>): Seat => ({
	host: game.p1.id,
	...(game.invited !== undefined && { invited: game.invited }),
	...(game.opened !== undefined && { opened: game.opened }),
});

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
	if (game.stage === "canceled")
		return stageView(t, l, rockPaperScissorsStage(state))!;
	const title = textBlock(t.games.shared.heading(l.title(t)));
	const rules = lobbyRules(t, l);
	if (game.stage === "over") {
		const { p1, p2 } = game;
		const picks = t.games.shared.small(
			t.games.result.versus(picked(p1), picked(p2)),
		);
		const [winner, loser] =
			CHOICES[p1.choice].beats === p2.choice ? [p1, p2] : [p2, p1];
		const result =
			p1.choice === p2.choice
				? r.tie(r.choices[p1.choice].name)
				: resultLine(
						t,
						winner.id,
						r.beats(
							r.choices[winner.choice].name,
							r.choices[loser.choice].name,
						),
					);
		const stage = rockPaperScissorsStage(state);
		return layout<string>([
			container(
				{
					accent:
						p1.choice === p2.choice
							? GAME_ACCENT.ended
							: GAME_ACCENT.won,
				},
				[
					title,
					textBlock(result),
					textBlock(picks),
					// a rematch posted before games kept its link
					...(game.rematched === true
						? [textBlock(t.games.shared.rematchPosted)]
						: []),
					...finishedRows(t, stage, []).map((buttons) =>
						row(...buttons),
					),
					rules,
				],
			),
		]);
	}
	const second =
		game.stage === "lobby"
			? waitingFor(t, game.invited)
			: status(t, game.p2, 2);
	const closes =
		game.stage === "lobby" && game.opened !== undefined
			? game.opened + LOBBY_MS
			: undefined;
	return layout<string>([
		container({}, [
			title,
			textBlock(joinText([status(t, game.p1, 1), second], "\n")),
			textBlock(r.hidden),
			...(closes === undefined
				? []
				: [
						textBlock(
							t.games.lobby.closes(
								timestamp(Math.floor(closes / 1000), "R"),
							),
						),
					]),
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
			rules,
		]),
	]);
}

const privately = (text: TextLike): GameUpdate<RockPaperScissorsState> => ({
	response: reply(text, { visibility: "private" }),
});

/** What the presser picked, for them alone: the game shows only that they picked. */
const youPicked = (t: Catalog, choice: Choice) =>
	reply(
		t.games.rockPaperScissors.youPicked(
			drawn(CHOICES[choice].emoji),
			t.games.rockPaperScissors.choices[choice].label,
		),
		{ visibility: "private" },
	);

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
			(isChoice(name) ||
				name === "end" ||
				name === "rematch" ||
				name === "again")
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
			// a canceled game's one button is Post again, as every game's
			if (game.stage === "canceled")
				return (await stagePress(ctx, {
					game: rockPaperScissors,
					lobby: rockPaperScissorsLobby,
					state,
					stage: rockPaperScissorsStage(state),
					name,
				}))!;
			if (game.stage === "over") {
				if (name === "rematch" && game.rematched === false)
					return await rematch(ctx, {
						game: rockPaperScissors,
						lobby: rockPaperScissorsLobby,
						players: [game.p1.id, game.p2.id],
						pressed: (link) => ({ ...state, rematch: link }),
					});
				return privately(ctx.t.games.shared.over);
			}
			if (name === "end") {
				// Cancel is drawn only until player 2 comes
				if (game.stage === "playing") notDrawn(name);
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
			// the lobby closes by itself (lobby.ts lobbyExpiry); a pick that comes first
			// closes it here
			if (
				game.stage === "lobby" &&
				game.opened !== undefined &&
				ctx.now() >= game.opened + LOBBY_MS
			)
				return {
					state: rockPaperScissorsLobby.expired(seatOfLobby(game)),
					response: fail(
						ctx.t.games.lobby.tooLate(slashMention("play")),
					),
				};
			const seated =
				game.stage === "lobby" ? [game.p1] : [game.p1, game.p2];
			const me = seated.find((p) => p.id === by);
			if (me) {
				if (me.choice)
					return privately(
						r.alreadyPicked(r.choices[me.choice].name),
					);
				// the stored player who pressed: their pick is all that changes
				const mine = state.p1.id === by ? "p1" : "p2";
				return {
					state: { ...state, [mine]: { id: by, choice: name } },
					response: youPicked(ctx.t, name),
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
			return {
				state: { ...state, p2: { id: by, choice: name } },
				response: youPicked(ctx.t, name),
			};
		},
	});
