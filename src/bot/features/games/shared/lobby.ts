// How every two-player game starts and ends. One member opens a lobby, for anyone or for
// one member they challenge; Join starts the game on the same message, and Cancel (by
// either of them) closes it. A lobby nobody joins closes by itself after LOBBY_MS. While
// the game is on, a player can give up, and a player who waited IDLE_MS for the other's
// move can claim the win (forfeit.ts asks first). When the game is over, either player
// can press Rematch, which posts a new lobby challenging the other.
//
// Each game keeps its own state, with its lobby as one of its states; these functions
// draw that state and answer its buttons, so the lobby looks and behaves the same in
// every game.

import {
	button,
	fail,
	joinText,
	mention,
	slashMention,
	timedEvent,
	timestamp,
	type Button,
	type Catalog,
	type Ctx,
	type Layout,
	type LayoutRow,
	type Localized,
	type Plain,
	type Response,
	type Sent,
	type Text,
	viewWithIds,
} from "../../../framework";
import { DAY, MINUTE } from "../../../../lib/time-units";
import { logger } from "../../../../observability/log";
import { isRecord } from "../../../../lib/is-record";
import { offerForfeit } from "./forfeit";
import { storedGameState, twoPlayerGame } from "./registry";
import { gameButton } from "./buttons";
import {
	ABANDONED_REASON,
	GAME_ACCENT,
	GAVE_UP_REASON,
	GIVE_UP,
	gameMessage,
	notDrawn,
	refuse,
	rulesPart,
	type Game,
	type GameUpdate,
} from "./game";
import { countStarted } from "../game-metrics";
import { plainOf } from "../../../framework";

const log = logger("games");

/** How long a lobby stays open for someone to join. */
export const LOBBY_MS = 15 * MINUTE;
/** How long a player may take to move before the other can claim the win. */
const IDLE_MS = DAY;

/**
 * Who opened the lobby, whom they challenged (if anyone), and when it opened (ms; lobbies
 * stored before they closed by themselves have no time and stay open).
 */
export type Seat = { host: string; invited?: string; opened?: number };

/**
 * A lobby as a game stores it: who opened it (`initiator`), whom they challenged and when.
 * Tic tac toe lobbies stored before every game used `initiator` name the host
 * `first_player`; seatOf reads either.
 */
export type Joining =
	| { initiator: string; invited?: string; opened?: number }
	| { first_player: string; invited?: string; opened?: number };

/** The lobby fields a game stores for this seat. */
export const joining = (
	seat: Seat,
): { initiator: string; invited?: string; opened?: number } => ({
	initiator: seat.host,
	...(seat.invited !== undefined && { invited: seat.invited }),
	...(seat.opened !== undefined && { opened: seat.opened }),
});

/** The seat of a stored lobby. */
export function seatOf(j: Joining): Seat {
	return {
		host: "initiator" in j ? j.initiator : j.first_player,
		...(j.invited !== undefined && { invited: j.invited }),
		...(j.opened !== undefined && { opened: j.opened }),
	};
}

/** When the lobby closes if nobody joins (ms); undefined for one that stays open. */
const closesAt = (seat: Seat): number | undefined =>
	seat.opened === undefined ? undefined : seat.opened + LOBBY_MS;

/** Discord's "in 15 minutes" for a time in ms. */
const relative = (ms: number): Text => timestamp(Math.floor(ms / 1000), "R");

/** What /play, Rematch and a canceled game's message need to know of a game. */
export type Lobby<S> = {
	/** the game's name, as /play lists it */
	title: Localized<Plain>;
	/** a game you can't play against yourself */
	forTwo?: true;
	/** a new lobby */
	open(seat: Seat): S;
	/** the game, once `guest` joins `host` */
	begin(host: string, guest: string, ctx: Ctx): S;
	/** the lobby, closed by `by` */
	canceled(seat: Seat, by: string): S;
	/** the lobby, closed because nobody joined in time */
	expired(seat: Seat): S;
};

/** A game whose lobby is this one (stageView, stagePress), which says how to win. */
export type SharedLobby<S> = Lobby<S> & {
	/** one line on how to win, at most 100 characters */
	goal: Localized<Plain>;
	/** the rules, as a list: the part at the bottom of the lobby and the board */
	rules: Localized<Text>;
};

/** The rules part of a game whose lobby is this one. */
export const lobbyRules = <S>(t: Catalog, l: SharedLobby<S>) =>
	rulesPart(t, l.goal(t), l.rules(t));

/** The link to a message of this channel (Copy Message Link). */
export const messageLink = (ctx: Ctx, message: string): string =>
	`https://discord.com/channels/${ctx.guild?.id ?? "@me"}/${ctx.channelId}/${message}`;

const at = (id: string, ping = false) => mention({ user: id, ping });

/** Who can cancel a lobby: the member who opened it, and the member they challenged. */
export function whoCanCancel(t: Catalog, seat: Seat): Text {
	return seat.invited === undefined
		? t.games.lobby.onlyHostCancels(at(seat.host))
		: t.games.lobby.onlyEitherCancels(at(seat.host), at(seat.invited));
}

/** The lobby's message. The member challenged is pinged when it's posted. */
function lobbyView<S>(
	t: Catalog,
	l: SharedLobby<S>,
	seat: Seat,
): Layout<string> {
	const lt = t.games.lobby;
	const who =
		seat.invited === undefined
			? lt.wantsToPlay(at(seat.host))
			: lt.challenges(at(seat.host), at(seat.invited, true));
	const closes = closesAt(seat);
	return gameMessage(
		joinText(
			[
				lt.view(l.title(t), who),
				...(closes === undefined ? [] : [lt.closes(relative(closes))]),
			],
			"\n",
		),
		[
			[
				gameButton("join", lt.join, "accept"),
				gameButton("end", lt.cancel, "deny"),
			],
		],
		{ rules: lobbyRules(t, l) },
	);
}

/**
 * A lobby that was closed, by whom when the state knows or because nobody joined, in grey:
 * Post again opens a new lobby, which a link leads to once it is posted.
 */
function canceledView<S>(
	t: Catalog,
	l: Lobby<S>,
	stage: Extract<Stage<S>, { is: "canceled" }>,
): Layout<string> {
	const lt = t.games.lobby;
	const { by, expired, reposted } = stage;
	return gameMessage(
		expired
			? lt.expired(l.title(t))
			: by === undefined
				? lt.canceled(l.title(t))
				: lt.canceledBy(l.title(t), at(by)),
		[
			[
				reposted === undefined
					? gameButton(AGAIN, lt.postAgain, "primary")
					: button({ label: lt.goToNew, url: reposted }),
			],
		],
		{ accent: GAME_ACCENT.ended },
	);
}

/** Post again, on a closed lobby. */
const AGAIN = "again";

/**
 * A press on the lobby: Join (and the copy's Play against yourself) and Cancel; undefined
 * for the game's other buttons.
 */
async function lobbyPress<S>(
	ctx: Ctx,
	press: {
		game: Game<S>;
		lobby: SharedLobby<S>;
		state: S;
		seat: Seat;
		/** the button pressed */
		name: string;
	},
): Promise<GameUpdate<S> | undefined> {
	const { game, lobby: l, state, seat, name } = press;
	const by = ctx.user.id;
	const lt = ctx.t.games.lobby;
	if (name === "end") {
		if (by !== seat.host && by !== seat.invited)
			return refuse(whoCanCancel(ctx.t, seat));
		return { state: l.canceled(seat, by) };
	}
	if (name !== "join" && name !== "join_anyway") return undefined;
	// the lobby closes by itself (lobbyExpiry); a Join that comes first closes it here
	const closes = closesAt(seat);
	if (closes !== undefined && ctx.now() >= closes)
		return {
			state: l.expired(seat),
			response: fail(lt.tooLate(slashMention("play"))),
		};
	if (seat.invited !== undefined && by !== seat.invited)
		return refuse(
			by === seat.host
				? lt.waitFor(at(seat.invited))
				: lt.onlyInvitedJoins(at(seat.host), at(seat.invited)),
		);
	if (by === seat.host && name !== "join_anyway") {
		if (l.forTwo) return refuse(lt.forTwo(plainOf(l.title(ctx.t))));
		return await playAgainstYourself(game, state, ctx);
	}
	return { state: l.begin(seat.host, by, ctx) };
}

/**
 * Joining your own game: a copy of the game, offered in a message only you see, whose
 * button joins it as the other player too.
 */
export async function playAgainstYourself<S>(
	game: Game<S>,
	state: S,
	ctx: Ctx,
): Promise<GameUpdate<S>> {
	const response = await game.create(ctx, state, {
		visibility: "private",
		first: () =>
			gameMessage(ctx.t.games.lobby.alreadyIn, [
				[
					gameButton(
						"join_anyway",
						ctx.t.games.lobby.playAgainstYourself,
						"secondary",
					),
				],
			]),
	});
	// the copy is a game of its own, ended (or abandoned) apart from the lobby
	countStarted(game.kind);
	return { response };
}

/** Rematch: what a finished game shows until someone presses it (its label: rematchButton). */
const REMATCH = {
	name: "rematch",
	style: "primary",
} as const;

/** The button a finished game shows until someone presses it. */
const rematchButton = (t: Catalog): Button<string> =>
	gameButton(REMATCH.name, t.games.shared.rematch, REMATCH.style);

/** The link a finished game shows once its rematch is posted. */
function rematchLink(t: Catalog, link: string): Button<never> {
	return button({ label: t.games.shared.goToRematch, url: link });
}

/**
 * Rematch: a new lobby in the channel in which the presser challenges the other player
 * (or, for a game played alone, a new game against yourself). `pressed` is the finished
 * game with a link to its rematch in place of its Rematch button.
 */
export async function rematch<S>(
	ctx: Ctx,
	opts: {
		game: Game<S>;
		lobby: Lobby<S>;
		players: readonly [string, string];
		/** the finished game with a link to its rematch */
		pressed: (link: string) => S;
	},
): Promise<GameUpdate<S>> {
	const { game, lobby: l, players, pressed } = opts;
	const by = ctx.user.id;
	if (!players.includes(by)) return notInGame(ctx.t, players, "rematch");
	const other = players[0] === by ? players[1] : players[0];
	const posted =
		other === by
			? messageLink(ctx, (await game.post(ctx, l.begin(by, by, ctx))).id)
			: (
					await openLobby(
						ctx,
						game,
						l,
						{ host: by, invited: other },
						"post",
					)
				).posted;
	countStarted(game.kind);
	return { state: pressed(posted) };
}

/** Post again: a new lobby by the presser, which anyone can join; the closed one links to it. */
async function postAgain<S>(
	ctx: Ctx,
	game: Game<S>,
	l: Lobby<S>,
	stage: Extract<Stage<S>, { is: "canceled" }>,
): Promise<GameUpdate<S>> {
	const { posted } = await openLobby(
		ctx,
		game,
		l,
		{ host: ctx.user.id },
		"post",
	);
	countStarted(game.kind);
	return { state: stage.repost(posted) };
}

// ---------------------------------------------------------------- a lobby closing by itself

/** A lobby to close if it is still open: its game's element and row, and its message. */
type Expiry = {
	kind: string;
	row: number;
	/** when it opened (ms): a lobby opened again since isn't closed */
	opened: number;
	channel: string;
	message: string;
};

/**
 * Closes a lobby nobody joined (openLobby schedules it): its state becomes expired and its
 * message says so, without buttons. A lobby that was joined or canceled is left alone.
 */
export const lobbyExpiry = timedEvent<Expiry>({
	kind: "GAME_LOBBY_EXPIRY",
	parse(data) {
		if (!isRecord(data)) return undefined;
		const { kind, opened, channel, message } = data;
		const id = data.row;
		return typeof kind === "string" &&
			typeof id === "number" &&
			typeof opened === "number" &&
			typeof channel === "string" &&
			typeof message === "string"
			? { kind, row: id, opened, channel, message }
			: undefined;
	},
	async run(ctx, e) {
		const entry = twoPlayerGame(e.kind);
		if (!entry) return;
		await ctx.elements.withLock(e.row, async () => {
			const stored = await ctx.elements.load(e.row);
			if (!stored || stored.kind !== e.kind) return;
			const state: unknown = storedGameState(entry.game, stored.state);
			if (state === undefined) return;
			const stage = entry.stageOf(state);
			if (stage.is !== "joining" || stage.seat.opened !== e.opened)
				return;
			const next: unknown = entry.lobby.expired(stage.seat);
			const closed = entry.stageOf(next);
			// an expired lobby is a closed one
			if (closed.is !== "canceled")
				throw new Error("expired, not closed");
			if (
				!(await ctx.elements.advance(
					e.row,
					stored.stage,
					next,
					ctx.now(),
				))
			)
				return;
			const view = viewWithIds(
				entry.game,
				{ id: e.row, stage: stored.stage + 1 },
				canceledView(ctx.guildT, entry.lobby, closed),
			);
			await ctx.discord
				.edit(
					e.channel as Sent["channelId"],
					e.message as Sent["messageId"],
					view,
				)
				// the lobby's message may have been deleted
				.catch((err: unknown) =>
					log.warn("closing a lobby failed", { err }),
				);
		});
	},
});

/** A game posted in the channel: the link to its message. */
export type Posted = { posted: string };

/**
 * Opens a lobby for `seat`, opened now, and closes it after LOBBY_MS if nobody joined:
 * `as: "answer"` is the command's answer (Discord shows who used it), `as: "post"` is posted
 * in the channel.
 */
export async function openLobby<S>(
	ctx: Ctx,
	game: Game<S>,
	l: Lobby<S>,
	seat: Omit<Seat, "opened">,
	as: "post",
): Promise<Posted>;
export async function openLobby<S>(
	ctx: Ctx,
	game: Game<S>,
	l: Lobby<S>,
	seat: Omit<Seat, "opened">,
	as: "answer" | "post",
): Promise<Response | Posted>;
export async function openLobby<S>(
	ctx: Ctx,
	game: Game<S>,
	l: Lobby<S>,
	seat: Omit<Seat, "opened">,
	as: "answer" | "post",
): Promise<Response | Posted> {
	const opened = ctx.now();
	const state = l.open({ ...seat, opened });
	// a timed event belongs to a server: a lobby elsewhere closes on a late Join only
	const expire = async (sent: Sent, id: number) => {
		if (!ctx.guild) return;
		await ctx.schedule(
			lobbyExpiry,
			{
				kind: game.kind,
				row: id,
				opened,
				channel: sent.channelId,
				message: sent.messageId,
			},
			{ in: LOBBY_MS, key: `GAME_LOBBY:${id}` },
		);
	};
	if (as === "answer")
		return await game.create(ctx, state, { onSent: expire });
	const posted = await game.post(ctx, state);
	await expire(
		{ channelId: ctx.channelId, messageId: posted.id },
		posted.row,
	);
	return { posted: messageLink(ctx, posted.id) };
}

// ---------------------------------------------------------------- what every game shares

/** Where a two-player game stands, for the presses and views every game shares. */
export type Stage<S> =
	| { is: "joining"; seat: Seat }
	| {
			is: "canceled";
			by?: string;
			expired?: boolean;
			/** the link to the lobby Post again opened */
			reposted?: string;
			/** the closed lobby once Post again is pressed, with the link to the new one */
			repost(link: string): S;
	  }
	| { is: "playing" }
	| {
			is: "over";
			players: readonly [string, string];
			/** a rematch was posted already: true, or the link to it */
			rematched: Rematched;
			/** the finished game once its Rematch is pressed, with the link to the rematch */
			pressed(link: string): S;
	  };

/**
 * Whether a finished game's rematch was posted: no, the link to it, or yes (games whose
 * rematch was posted before they kept its link).
 */
export type Rematched = false | true | string;

/** A finished game's stage: its two players, and whether its rematch was posted (Rematch marks it). */
export function overStage<S extends { rematch?: true | string }>(
	state: S,
	players: readonly [string, string],
): Stage<S> {
	return {
		is: "over",
		players,
		rematched: state.rematch ?? false,
		pressed: (link) => ({ ...state, rematch: link }),
	};
}

/** A closed lobby's stage: who closed it, or nobody joined, and its Post again. */
export function canceledStage<
	S extends { by?: string; expired?: true; reposted?: string },
>(state: S): Stage<S> {
	return {
		is: "canceled",
		...(state.by !== undefined && { by: state.by }),
		...(state.expired && { expired: true }),
		...(state.reposted !== undefined && { reposted: state.reposted }),
		repost: (link) => ({ ...state, reposted: link }),
	};
}

/** The answer to a press on a finished game. */
export const over = <S>(t: Catalog): GameUpdate<S> =>
	refuse(t.games.shared.over);

/** The lobby's and a canceled game's message; undefined once the game has started. */
export function stageView<S>(
	t: Catalog,
	l: SharedLobby<S>,
	stage: Stage<S>,
): Layout<string> | undefined {
	if (stage.is === "joining") return lobbyView(t, l, stage.seat);
	if (stage.is === "canceled") return canceledView(t, l, stage);
	return undefined;
}

/**
 * The presses every two-player game answers alike: the lobby's buttons and Rematch on a
 * finished one. Undefined for the game's own presses. A canceled game has no buttons.
 */
export async function stagePress<S>(
	ctx: Ctx,
	press: {
		game: Game<S>;
		lobby: SharedLobby<S>;
		state: S;
		stage: Stage<S>;
		/** the button pressed */
		name: string;
	},
): Promise<GameUpdate<S> | undefined> {
	const { game, lobby, state, stage, name } = press;
	if (stage.is === "joining")
		return (
			(await lobbyPress(ctx, {
				game,
				lobby,
				state,
				seat: stage.seat,
				name,
			})) ?? notDrawn(name)
		);
	if (stage.is === "canceled") {
		// Post again is drawn until it is pressed
		if (name !== AGAIN || stage.reposted !== undefined) notDrawn(name);
		return await postAgain(ctx, game, lobby, stage);
	}
	if (stage.is === "over" && name === REMATCH.name)
		return stage.rematched !== false
			? over(ctx.t)
			: await rematch(ctx, {
					game,
					lobby,
					players: stage.players,
					pressed: (link) => stage.pressed(link),
				});
	return undefined;
}

/**
 * `rows`, with Rematch on a row of its own when the game is over, or the link to the
 * rematch once it was posted.
 */
export function finishedRows<S>(
	t: Catalog,
	stage: Stage<S>,
	rows: LayoutRow<string>[],
): LayoutRow<string>[] {
	if (stage.is !== "over") return rows;
	if (stage.rematched === false) return [...rows, [rematchButton(t)]];
	if (stage.rematched === true) return rows;
	return [...rows, [rematchLink(t, stage.rematched)]];
}

/**
 * The answer to a press by someone who isn't playing: who is, and how to start a game of
 * your own (`what`: what only the players can do, play or start a rematch).
 */
export function notInGame<S>(
	t: Catalog,
	players: readonly string[],
	what: "play" | "rematch" = "play",
): GameUpdate<S> {
	const lt = t.games.lobby;
	const [a, b] = players;
	const who =
		a === undefined || b === undefined || a === b
			? at(a ?? b ?? "")
			: lt.both(at(a), at(b));
	const play = slashMention("play");
	return refuse(
		what === "play"
			? lt.onlyPlayersPlay(who, play)
			: lt.onlyPlayersRematch(who, play),
	);
}

/** A game with turns, as Give Up and claiming the win see it. */
export type Turns = {
	/** the game's element kind */
	kind: string;
	players: readonly [string, string];
	/** the player to move; undefined when neither is waiting for the other */
	turn: string | undefined;
	/** when the last move was made (the game began, for the first): ms */
	moved?: number;
};

/** When `by` can claim the win, if they wait for the other player's move (ms). */
function claimableAt(g: Turns, by: string): number | undefined {
	const [a, b] = g.players;
	if (a === b || g.moved === undefined || g.turn === undefined)
		return undefined;
	if (by === g.turn || !g.players.includes(by)) return undefined;
	return g.moved + IDLE_MS;
}

/** Whether `by` can claim the win now. */
const canClaim = (ctx: Ctx, g: Turns, by: string): boolean => {
	const from = claimableAt(g, by);
	return from !== undefined && ctx.now() >= from;
};

/** What a claim offers: whose move it was and since when. */
const claimOf = (g: Turns) => ({ from: g.turn!, since: g.moved! });

/**
 * Whose turn it is, for every game with turns: the answer for a player whose turn it
 * isn't (with the win to claim once the other took IDLE_MS) or someone who isn't
 * playing, undefined for the player to move.
 */
export async function turnOf<S>(
	ctx: Ctx,
	g: Turns,
	by: string,
): Promise<GameUpdate<S> | undefined> {
	if (by === g.turn) return undefined;
	if (!g.players.includes(by)) return notInGame(ctx.t, g.players);
	const lt = ctx.t.games.lobby;
	const turn = at(g.turn ?? "");
	if (canClaim(ctx, g, by))
		return {
			response: await offerForfeit(ctx, g.kind, { claim: claimOf(g) }),
		};
	const from = claimableAt(g, by);
	return refuse(
		from === undefined
			? lt.notYourTurn(turn)
			: lt.notYourTurnUntil(turn, relative(from)),
	);
}

/**
 * Give Up and claiming the win, for every game with turns: `give_up` (the game's button)
 * asks first, privately (forfeit.ts), whose answer comes back as GIVE_UP.confirmed or
 * GIVE_UP.claim. `end` is the game won by the player in seat `winner` (0 or 1, in the
 * order of `players`) for `reason`. `seat` is the seat to move: in a game against
 * yourself, where both seats are the same member, it is the seat that gives up. Undefined
 * for the game's other presses.
 */
export async function forfeitPress<S>(
	ctx: Ctx,
	name: string,
	g: Turns & {
		seat: 0 | 1 | undefined;
		end(winner: 0 | 1, reason: string): S;
	},
): Promise<GameUpdate<S> | undefined> {
	if (
		name !== "give_up" &&
		name !== GIVE_UP.confirmed &&
		name !== GIVE_UP.claim
	)
		return undefined;
	const by = ctx.user.id;
	const [a, b] = g.players;
	if (!g.players.includes(by)) return notInGame(ctx.t, g.players);
	if (name === "give_up")
		return {
			response: await offerForfeit(ctx, g.kind, {
				giveUp: true,
				...(canClaim(ctx, g, by) && { claim: claimOf(g) }),
			}),
		};
	// a player may give up at any time, on their turn or not
	if (name === GIVE_UP.confirmed) {
		const loser = a === b ? (g.seat ?? 0) : by === a ? 0 : 1;
		return { state: g.end(loser === 0 ? 1 : 0, GAVE_UP_REASON) };
	}
	if (!canClaim(ctx, g, by)) return refuse(ctx.t.games.forfeit.cantClaim);
	// never in a game against yourself (claimableAt)
	return { state: g.end(by === a ? 0 : 1, ABANDONED_REASON) };
}
