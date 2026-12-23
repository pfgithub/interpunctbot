// Battleship for two players, with hidden boards. The game is a public message in the
// channel: who plays, whose turn it is and what the last shot hit, never where the ships
// are. Each player sees their own board in a message only they see (Your board): they
// place their ships there, then fire at the other player's board. A board press changes
// the game's row and edits the public message.
//
// A private message can be edited only through the interaction that answered with it, for
// INTERACTION_TOKEN_MS: when the other player acts, a board pressed (or opened) within that
// time is brought up to date. An older board shows the game as it was at its last press;
// ↻ Refresh (or any button) brings it up to date. If editing the public message fails, a
// press on it redraws it first.

import type { ChannelId, MessageId } from "../../../../lib/snowflake";
import {
	playersLine,
	reasonText,
	resultLine,
	turnLine,
} from "../shared/game-over";
import { boardMessage } from "../shared/board-view";
import { GAME_KINDS, OTHER_KINDS } from "../shared/kinds";
import {
	INTERACTION_TOKEN_MS,
	element,
	fixedText,
	joinText,
	mention,
	reply,
	userMarkdown,
	type Catalog,
	type Ctx,
	type View,
	type Row,
	type Text,
	type TextLike,
} from "../../../framework";
import { logger } from "../../../../observability/log";
import { gameEnded } from "../../../../observability/bot-metrics";
import { gameName } from "../game-metrics";
import { drawGrid, createGrid, type Grid } from "../shared/grid";
import {
	GAVE_UP_REASON,
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	OLD_RULES_BUTTON,
	buttonNameCodec,
	gameMessage,
	giveUpMenu,
	refuse,
	type Game,
	type GameUpdate,
	notDrawn,
} from "../shared/game";
import { gameButton, type ButtonStyle } from "../shared/buttons";
import {
	forfeitPress,
	joining,
	notInGame,
	over,
	seatOf,
	stagePress,
	stageView,
	type Joining,
	type SharedLobby,
	type Stage,
	canceledStage,
	lobbyRules,
	overStage,
} from "../shared/lobby";
import {
	DIRECTIONS,
	FLEET,
	SHIPS,
	SIZE,
	WATER,
	emptyGrid,
	isShip,
	fireShot,
	placeShip,
	placed,
	shipFits,
	shipsLeft,
	squareName,
	type ShipGrid,
	type ShipNumber,
} from "./rules";
import { buttonName, numberOf, pairOf, valueOf } from "../shared/button-names";
import { drawn } from "../shared/text";

// the buttons with values in their names (shared/button-names.ts)
/** a ship to place: "ship,<1 to 5>" */
const SHIP = "ship";
/** no ship picked yet; stored as 0 in saved boards */
const NO_SHIP = 0;
/** place it from the crosshair in a direction: "put,<dx>,<dy>" */
const PUT = "put";
/** a column or a row for the crosshair: "num,<x or y>,<0 to 9>" */
const AXIS = "num";

/** The column or row an AXIS button aims at. */
function axisOf(name: string): { axis: "x" | "y"; n: number } | undefined {
	const [mode, n] = valueOf(name, AXIS)?.split(",") ?? [];
	const at = Number(n);
	if (n === undefined || !Number.isInteger(at)) return undefined;
	return { axis: mode === "x" ? "x" : "y", n: at };
}

const log = logger("battleship");

type Seat = 0 | 1;

/**
 * The last thing that happened, for everyone: what was said and who it names, drawn in the
 * server's language (lastText). Games stored before keep it as markdown in the server's
 * language when it happened.
 */
type Last =
	| string
	| { said: "bothReady" }
	| { said: "missed" | "hit"; by: string; square: string }
	| {
			said: "sank" | "sankLast";
			by: string;
			square: string;
			ship: ShipNumber;
	  };

export type BattleshipState =
	| ({ phase: "joining" } & Joining)
	| { phase: "canceled"; by?: string; expired?: true; reposted?: string }
	| {
			phase: "placing" | "playing" | "over";
			players: [string, string];
			grids: [ShipGrid, ShipGrid];
			ready: [boolean, boolean];
			/** whose turn it is to fire */
			turn: Seat;
			/** the last thing that happened, for everyone */
			last?: Last;
			/** `gaveUp`: the other player gave up, or stopped playing */
			winner?: { seat: Seat; reason: string; gaveUp?: true };
			/** when a player last acted (placed, got ready or fired), or the game began (ms) */
			moved?: number;
			/** the public message, edited when a player acts on their board */
			message?: { channel: ChannelId; id: MessageId };
			/** the game is over and a rematch was posted: the link to it (true: posted before links were kept) */
			rematch?: true | string;
	  };
type Started = Extract<BattleshipState, { players: unknown }>;

/** What a board shows of the game: your grid, and your shots at theirs. */
type Seen = {
	phase: Started["phase"];
	mine: ShipGrid;
	/** only the squares you fired at: whether they hit */
	theirs: Grid<{ attacked: boolean; hit: boolean }>;
	ready: [mine: boolean, theirs: boolean];
	myTurn: boolean;
	opponent: string;
	last?: Last;
	won?: boolean;
	reason?: string;
};

export type BattleshipPlayerBoardState = {
	/** the game's row */
	game: number;
	seat: Seat;
	view: "mine" | "theirs";
	crosshair: { x?: number; y?: number };
	/** choosing ship `ship` (NO_SHIP: none yet) and which way it goes from the crosshair */
	placing?: { ship: ShipNumber | typeof NO_SHIP };
	seen: Seen;
};

const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);

/** The seat of player `id`; undefined for someone else. */
function seatIn(game: Started, id: string): Seat | undefined {
	if (game.players[0] === id) return 0;
	if (game.players[1] === id) return 1;
	return undefined;
}

function seen(game: Started, seat: Seat): Seen {
	const theirs = game.grids[other(seat)];
	return {
		phase: game.phase,
		mine: game.grids[seat],
		theirs: createGrid(SIZE, SIZE, (x, y) => {
			const t = theirs.tiles[y]![x]!; // both grids are SIZE by SIZE
			return {
				attacked: t.attacked,
				hit: t.attacked && t.ship !== WATER,
			};
		}),
		ready: [game.ready[seat], game.ready[other(seat)]],
		myTurn: game.phase === "playing" && game.turn === seat,
		opponent: game.players[other(seat)],
		last: game.last,
		won: game.winner && game.winner.seat === seat,
		reason: game.winner?.reason,
	};
}

const at = (id: string) => mention({ user: id, ping: false });

/** The last thing that happened, as stored with the game (fireAt, ready), in `t`'s words. */
function lastText(t: Catalog, last: Last): Text {
	// stored as markdown before: in the server's language when it happened
	if (typeof last === "string") return userMarkdown(last);
	const bt = t.games.battleship;
	switch (last.said) {
		case "bothReady":
			return bt.bothReady;
		case "missed":
			return bt.missed(at(last.by), last.square);
		case "hit":
			return bt.hit(at(last.by), last.square);
		case "sank":
			return bt.sank(at(last.by), last.square, bt.ships[last.ship]);
		case "sankLast":
			return bt.sankLast(at(last.by), last.square, bt.ships[last.ship]);
	}
}

/**
 * The last thing that happened, as the game shows it: "Both players are ready." stays only
 * until the first shot, or the end of a game given up before it.
 */
const shownLast = (
	phase: Started["phase"],
	last: Last | undefined,
): Last | undefined =>
	phase === "over" && typeof last === "object" && last.said === "bothReady"
		? undefined
		: last;

export const battleshipLobby: SharedLobby<BattleshipState> = {
	title: (t) => t.games.battleship.title,
	goal: (t) => t.games.battleship.goal,
	rules: (t) => t.games.battleship.rules,
	forTwo: true,
	open: (seat) => ({
		phase: "joining",
		...joining(seat),
	}),
	begin: (host, guest, ctx) => ({
		phase: "placing",
		players: [host, guest],
		grids: [emptyGrid(), emptyGrid()],
		ready: [false, false],
		turn: 0,
		message: ctx.message && { channel: ctx.channelId, id: ctx.message.id },
		moved: ctx.now(),
	}),
	canceled: (_, by) => ({ phase: "canceled", by }),
	expired: () => ({ phase: "canceled", expired: true }),
};

export function battleshipStage(
	state: BattleshipState,
): Stage<BattleshipState> {
	if (state.phase === "joining")
		return { is: "joining", seat: seatOf(state) };
	if (state.phase === "canceled") return canceledStage(state);
	if (state.phase !== "over") return { is: "playing" };
	return overStage(state, state.players);
}

/** The public message: never where the ships are. Posted for everyone: in the server's language. */
function renderGame(state: BattleshipState, ctx: Ctx) {
	const t = ctx.guildT;
	const bt = t.games.battleship;
	const stage = battleshipStage(state);
	// stageView draws both
	if (state.phase === "joining" || state.phase === "canceled")
		return stageView(t, battleshipLobby, stage)!;
	const [a, b] = state.players;
	const lines: Text[] = [];
	const last = shownLast(state.phase, state.last);
	if (last) lines.push(lastText(t, last));
	if (state.phase === "placing")
		for (const seat of [0, 1] as const) {
			const player = at(state.players[seat]);
			lines.push(
				state.ready[seat] ? bt.ready(player) : bt.placing(player),
			);
		}
	// a game given up before both were ready has no ships to count
	if (state.phase !== "placing" && state.ready[0] && state.ready[1])
		lines.push(
			bt.shipsLeft(
				at(a),
				shipsLeft(state.grids[0]),
				at(b),
				shipsLeft(state.grids[1]),
			),
		);
	let headline: Text;
	if (state.phase === "over") {
		const w = state.winner!;
		headline = resultLine(
			t,
			state.players[w.seat],
			w.reason,
			state.players,
		);
	} else if (state.phase === "placing") headline = bt.bothPlace;
	else headline = turnLine(t, state.players[state.turn]);
	const rows = [
		[
			gameButton("board", bt.yourBoard, "primary"),
			...(state.phase === "over" ? [] : [giveUpMenu(t)]),
		],
	];
	return boardMessage(
		t,
		{
			title: battleshipLobby.title(t),
			status: headline,
			board: joinText(lines, "\n"),
			players: playersLine(t, [{ id: a }, { id: b }]),
			hint: state.phase === "placing" ? bt.hintPlace : bt.hintFire,
			...(state.moved !== undefined && { moved: state.moved }),
			won: true,
			rules: lobbyRules(t, battleshipLobby),
		},
		stage,
		rows,
	);
}

export const battleship: Game<BattleshipState> = element({
	kind: GAME_KINDS.battleship,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	// a board press changes this row and edits the public message, which can fail; a
	// press on the message then redraws it (elements.ts), so its buttons work again
	render: renderGame,
	async update(state, name, ctx): Promise<GameUpdate<BattleshipState>> {
		const by = ctx.user.id;
		if (name === OLD_RULES_BUTTON) return { state };
		const shared = await stagePress(ctx, {
			game: battleship,
			lobby: battleshipLobby,
			state,
			stage: battleshipStage(state),
			name,
		});
		if (shared) return shared;
		if (state.phase === "joining" || state.phase === "canceled")
			return over(ctx.t);
		const seat = seatIn(state, by);
		if (seat === undefined) return notInGame(ctx.t, state.players);
		if (name === "board") {
			const board: BattleshipPlayerBoardState = {
				game: ctx.element!.id,
				seat,
				view: state.phase === "playing" ? "theirs" : "mine",
				crosshair: {},
				seen: seen(state, seat),
			};
			const id = await ctx.elements.insert(
				battleshipPlayerBoard.kind,
				board,
				ctx.now(),
			);
			// this answer is the board: the press's token edits it (refreshBoards)
			keepBoard(ctx, board.game, seat, id);
			return {
				response: reply(
					battleshipPlayerBoard.viewAt(ctx, {
						id,
						stage: 0,
						state: board,
					}),
					{ visibility: "private" },
				),
			};
		}
		if (state.phase === "over") return over(ctx.t);
		const forfeited = await forfeitPress<BattleshipState>(ctx, name, {
			kind: GAME_KINDS.battleship,
			players: state.players,
			turn: waitingFor(state),
			// battleship isn't played against yourself
			seat: undefined,
			...(state.moved !== undefined && { moved: state.moved }),
			end: (winner, reason) => {
				const ended: Started = {
					...state,
					phase: "over",
					winner: {
						seat: winner,
						reason,
						gaveUp: true,
					},
				};
				// both boards: the press was on the game's message
				if (ctx.element) refreshBoards(ctx, ctx.element.id, ended);
				return ended;
			},
		});
		if (forfeited) return forfeited;
		notDrawn(name);
	},
});

/**
 * The player the game waits for: the one to fire, or the one still placing ships once the
 * other is ready; undefined while both place them.
 */
function waitingFor(game: Started): string | undefined {
	if (game.phase === "playing") return game.players[game.turn];
	if (game.phase !== "placing" || game.ready[0] === game.ready[1])
		return undefined;
	return game.players[game.ready[0] ? 1 : 0];
}

// ---------------------------------------------------------------- a player's board

/** The grid with its letters and numbers, in the colours of the board setup. */
function drawPlayerGrid(s: BattleshipPlayerBoardState): Text {
	const { crosshair } = s;
	const placingShip = s.placing?.ship;
	const grid = createGrid(SIZE + 1, SIZE + 1, (x, y) => ({
		x: x - 1,
		y: y - 1,
	}));
	const board = drawGrid(grid, ({ x, y }) => {
		if (x === -1 && y === -1) return "🟦";
		const onX = x === crosshair.x;
		const onY = y === crosshair.y;
		if (y === -1)
			return onX ? "🟦" : String.fromCodePoint(0x1f1e6 + x) + "​";
		if (x === -1) return onY ? "🟦" : ((y + 1) % 10) + "️⃣";
		// x and y are 0 to SIZE - 1 here, inside the grids
		if (s.view === "mine") {
			const tile = s.seen.mine.tiles[y]![x]!;
			if (tile.attacked) return tile.ship !== WATER ? "❎" : "🔄";
			if (tile.ship !== WATER && placingShip !== tile.ship)
				return SHIPS[tile.ship].color;
			if (s.placing) return onX && onY ? "🔳" : "🟦";
			return onX !== onY ? "⬛" : "🟦";
		}
		const tile = s.seen.theirs.tiles[y]![x]!;
		if (tile.attacked) return tile.hit ? "🟥" : "🟦";
		return onX !== onY ? "🟧" : "⬛";
	});
	return drawn(board);
}

function status(t: Catalog, s: BattleshipPlayerBoardState): Text {
	const bt = t.games.battleship;
	const v = s.seen;
	const opponent = at(v.opponent);
	if (v.phase === "over") {
		const gaveUp = v.reason === GAVE_UP_REASON;
		// in words; a give-up is said below, with who gave up
		const reason = reasonText(t, undefined, v.reason ?? "", []);
		if (v.won)
			return gaveUp ? bt.youWonGaveUp(opponent) : bt.youWon(reason);
		return gaveUp
			? bt.theyWonGaveUp(opponent)
			: bt.theyWon(opponent, reason);
	}
	if (v.phase === "placing") {
		if (v.ready[0]) return bt.waitingToPlace(opponent);
		if (s.view === "theirs") return bt.placeOnYours;
		if (s.placing) return bt.pickShip;
		const left = FLEET.filter((ship) => !placed(v.mine).has(ship));
		return left.length
			? bt.placeShips(left.map((ship) => bt.ships[ship]))
			: bt.allPlaced;
	}
	if (!v.myTurn) return bt.waitingToFire(opponent);
	return s.view === "theirs" ? bt.yourTurnTheirs : bt.yourTurnMine;
}

/** A ship's button: green while it's being placed, grey once placed, blue until then. */
function shipButtonStyle(
	ship: ShipNumber,
	{
		picked,
		placedShips,
	}: {
		picked: ShipNumber | typeof NO_SHIP;
		placedShips: ReadonlySet<ShipNumber>;
	},
): ButtonStyle {
	if (ship === picked) return "accept";
	return placedShips.has(ship) ? "secondary" : "primary";
}

/** A player's own board, which only they see: in their language. */
function renderBoard(s: BattleshipPlayerBoardState, ctx: Ctx) {
	const t = ctx.t;
	const bt = t.games.battleship;
	const last = shownLast(s.seen.phase, s.seen.last);
	const content = joinText(
		[
			s.view === "mine" ? bt.yourBoardTitle : bt.theirBoardTitle,
			status(t, s),
			// what happened is said for everyone: in the server's language
			...(last ? [lastText(ctx.guildT, last)] : []),
			drawPlayerGrid(s),
		],
		"\n",
	);
	const { crosshair } = s;
	const aimed = crosshair.x !== undefined && crosshair.y !== undefined;
	if (s.placing) {
		const ship = s.placing.ship;
		return gameMessage(content, [
			[gameButton("back", bt.back, "secondary")],
			FLEET.map((n) =>
				gameButton(
					buttonName(SHIP, n),
					fixedText(SHIPS[n].color.repeat(SHIPS[n].length)),
					shipButtonStyle(n, {
						picked: ship,
						placedShips: placed(s.seen.mine),
					}),
					{ disabled: ship === n },
				),
			),
			DIRECTIONS.map(([dx, dy, label]) =>
				gameButton(
					buttonName(PUT, dx, dy),
					fixedText(label),
					ship ? "primary" : "secondary",
					{
						disabled:
							!ship ||
							!aimed ||
							!shipFits(s.seen.mine, {
								x: crosshair.x!,
								y: crosshair.y!,
								direction: [dx, dy],
								ship,
							}),
					},
				),
			),
		]);
	}
	const v = s.seen;
	const actions: Row<string> = [
		gameButton(
			"view",
			s.view === "mine" ? bt.goToTheirs : bt.goToYours,
			"secondary",
		),
	];
	if (s.view === "mine" && v.phase === "placing" && !v.ready[0])
		actions.push(
			gameButton("ships", bt.placeShip, "primary", { disabled: !aimed }),
			gameButton("ready", bt.readyButton, "accept", {
				disabled: placed(v.mine).size !== FLEET.length,
			}),
		);
	if (s.view === "theirs" && v.phase === "playing")
		actions.push(
			gameButton("fire", bt.fire, "deny", {
				disabled:
					!v.myTurn ||
					!aimed ||
					// aimed: both are set, by the 0 to 9 buttons
					v.theirs.tiles[crosshair.y!]![crosshair.x!]!.attacked,
			}),
		);
	actions.push(gameButton("refresh", bt.refresh, "secondary"));
	const axis = (mode: "x" | "y", n: number) =>
		gameButton(
			buttonName(AXIS, mode, n),
			// a column's letter or a row's number, as the grid's edges show them
			fixedText(
				mode === "x"
					? String.fromCharCode(0x41 + n)
					: String((n + 1) % 10),
			),
			crosshair[mode] === n ? "primary" : "secondary",
		);
	const five = (mode: "x" | "y", from: number) =>
		[0, 1, 2, 3, 4].map((i) => axis(mode, from + i));
	// the crosshair is for Place Ship on your board and Fire on theirs: elsewhere, and once
	// the game is over, the board has no aim buttons
	const aiming =
		(s.view === "mine" && v.phase === "placing" && !v.ready[0]) ||
		(s.view === "theirs" && v.phase === "playing");
	return gameMessage(content, [
		actions,
		...(aiming
			? [five("x", 0), five("x", 5), five("y", 0), five("y", 5)]
			: []),
	]);
}

/** A change to the game, or an answer instead; undefined: the game doesn't change. */
type Move = Started | { error: TextLike } | undefined;

/**
 * What a press on board `s` does to `game` (a copy, free to change). Errors answer the
 * presser (ctx.t); what happened is stored for everyone (ctx.guildT).
 */
function move(
	game: Started,
	s: BattleshipPlayerBoardState,
	name: string,
	ctx: Ctx,
): Move {
	const direction = pairOf(name, PUT);
	if (direction) return putShip(ctx.t, game, s, direction);
	if (name === "ready") return ready(game, s.seat);
	if (name === "fire") return fireAt(ctx, game, s);
	return undefined;
}

/** Puts the ship being placed at the crosshair, facing `direction`. */
function putShip(
	t: Catalog,
	game: Started,
	s: BattleshipPlayerBoardState,
	direction: readonly [number, number],
): Move {
	const { x, y } = s.crosshair;
	if (game.phase !== "placing" || game.ready[s.seat] || !s.placing?.ship)
		return { error: t.games.battleship.cantMoveShips };
	if (
		x === undefined ||
		y === undefined ||
		// place checks the direction
		!placeShip(game.grids[s.seat], {
			x,
			y,
			direction,
			ship: s.placing.ship,
		})
	)
		return { error: t.games.battleship.doesntFit };
	return game;
}

/**
 * The player is done placing; the game starts when both are. Ready is enabled only on a
 * board that shows every ship placed, and a placed ship stays placed (it can only move).
 */
function ready(game: Started, seat: Seat): Move {
	if (game.phase !== "placing" || game.ready[seat]) return undefined;
	game.ready[seat] = true;
	if (game.ready[other(seat)]) {
		game.phase = "playing";
		game.turn = 0;
		game.last = { said: "bothReady" };
	}
	return game;
}

/** Fires at the crosshair on the other player's grid. */
function fireAt(ctx: Ctx, game: Started, s: BattleshipPlayerBoardState): Move {
	const bt = ctx.t.games.battleship;
	const { seat } = s;
	const { x, y } = s.crosshair;
	if (game.phase !== "playing") return { error: bt.cantFire };
	if (game.turn !== seat)
		return {
			error: ctx.t.games.lobby.notYourTurn(at(game.players[other(seat)])),
		};
	// Fire is enabled only once the board's crosshair is set
	if (x === undefined || y === undefined)
		throw new Error("Fire pressed with no crosshair");
	const target = game.grids[other(seat)];
	// the crosshair is set by the 0 to 9 buttons, inside the grid
	if (target.tiles[y]![x]!.attacked) return { error: bt.alreadyFired };
	const shot = fireShot(target, x, y);
	// what happened, for everyone
	const by = game.players[seat];
	const square = squareName(x, y);
	if (shot.result === "miss") game.last = { said: "missed", by, square };
	else if (shot.result === "hit") game.last = { said: "hit", by, square };
	else if (shot.result === "sunk")
		game.last = { said: "sank", by, square, ship: shot.ship };
	else {
		game.last = { said: "sankLast", by, square, ship: shot.ship };
		game.phase = "over";
		game.winner = { seat, reason: "Sank every ship" };
		return game;
	}
	game.turn = other(seat);
	return game;
}

/** The board's own changes: the view, the crosshair, which ship is being placed. */
function look(
	s: BattleshipPlayerBoardState,
	name: string,
): BattleshipPlayerBoardState {
	if (name === "view")
		return {
			...s,
			view: s.view === "mine" ? "theirs" : "mine",
			crosshair: {},
			placing: undefined,
		};
	const aimedAt = axisOf(name);
	if (aimedAt) {
		const { axis, n } = aimedAt;
		return {
			...s,
			crosshair: {
				...s.crosshair,
				[axis]: s.crosshair[axis] === n ? undefined : n,
			},
		};
	}
	if (name === "ships") return { ...s, placing: { ship: NO_SHIP } };
	const ship = numberOf(name, SHIP);
	if (ship !== undefined && isShip(ship)) return { ...s, placing: { ship } };
	if (name === "back") return { ...s, placing: undefined };
	if (pairOf(name, PUT)) return { ...s, placing: undefined, crosshair: {} };
	if (name === "fire") return { ...s, crosshair: {} };
	return s;
}

/** A board that can still be edited: its row, and its latest press's way to edit it. */
type LiveBoard = {
	board: number;
	edit: (view: View) => Promise<void>;
	/** when its token was given (ms) */
	at: number;
	/** the player's language, which the board is in */
	t: Catalog;
};

/**
 * The boards that can be edited, by "<game row>:<seat>", in this process (a guild's presses
 * come to one process); a restart forgets them, and ↻ Refresh still works.
 */
const liveBoards = new Map<string, LiveBoard>();
/** a token this close to INTERACTION_TOKEN_MS isn't used: the edit could come too late */
const TOKEN_MARGIN_MS = 30_000;

const boardKey = (game: number, seat: Seat) => `${game}:${seat}`;

/** Keeps `board`, which `ctx`'s press answered with, as its player's board to edit. */
function keepBoard(ctx: Ctx, game: number, seat: Seat, board: number): void {
	if (!ctx.editLater) return;
	const now = ctx.now();
	for (const [key, b] of liveBoards)
		if (now - b.at > INTERACTION_TOKEN_MS) liveBoards.delete(key);
	liveBoards.set(boardKey(game, seat), {
		board,
		edit: ctx.editLater,
		at: now,
		t: ctx.t,
	});
}

/**
 * Brings the players' boards up to date with `game` (but `except`'s, which the press
 * answers), where their token still takes an edit; in the background: a board that can't
 * be edited shows the game at its next press.
 */
function refreshBoards(
	ctx: Ctx,
	game: number,
	state: Started,
	except?: Seat,
): void {
	for (const seat of [0, 1] as const) {
		if (seat === except) continue;
		const live = liveBoards.get(boardKey(game, seat));
		if (!live) continue;
		if (ctx.now() - live.at > INTERACTION_TOKEN_MS - TOKEN_MARGIN_MS) {
			liveBoards.delete(boardKey(game, seat));
			continue;
		}
		refreshBoard(ctx, live, seen(state, seat)).catch((err: unknown) => {
			liveBoards.delete(boardKey(game, seat));
			log.warn("updating a board failed", { err });
		});
	}
}

/** One board shown again with what its player now sees of the game. */
async function refreshBoard(ctx: Ctx, live: LiveBoard, now: Seen) {
	await ctx.elements.withLock(live.board, async () => {
		const row = await ctx.elements.load(live.board);
		if (!row || row.kind !== battleshipPlayerBoard.kind) return;
		const board = row.state as BattleshipPlayerBoardState;
		if (JSON.stringify(board.seen) === JSON.stringify(now)) return;
		const next = { ...board, seen: now };
		const view = battleshipPlayerBoard.viewAt(
			{ ...ctx, t: live.t },
			{ id: live.board, stage: row.stage + 1, state: next },
		);
		if (
			!(await ctx.elements.advance(
				live.board,
				row.stage,
				next,
				ctx.now(),
			))
		)
			return;
		await live.edit(view);
	});
}

/** Shows the game's new state on its public message. */
async function editGameMessage(
	ctx: Ctx,
	row: { id: number; stage: number; state: Started },
): Promise<void> {
	const m = row.state.message;
	if (!m) return;
	await ctx.discord
		.edit(m.channel, m.id, battleship.viewAt(ctx, row))
		// the public message may have been deleted; the boards still play
		.catch((e: unknown) => log.warn("editing the game failed", { err: e }));
}

/**
 * The game a board belongs to, once started. The row's kind is checked first: battleship
 * stores only BattleshipState, and only a started game has players.
 */
function startedOf(state: unknown): Started | undefined {
	if (typeof state !== "object" || state == null) return undefined;
	if (!("players" in state) || !Array.isArray(state.players))
		return undefined;
	return state as Started;
}

/** how often a board press tries its move on a game row that keeps changing under it */
const MOVE_ATTEMPTS = 3;

export const battleshipPlayerBoard: Game<BattleshipPlayerBoardState> = element({
	kind: OTHER_KINDS.battleshipPlayerBoard,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	render: renderBoard,
	async update(
		s,
		name,
		ctx,
	): Promise<GameUpdate<BattleshipPlayerBoardState>> {
		let now: Started | undefined;
		// the other player's board changes the same game row: when their press is stored
		// between this one's read and write (both press Ready at once), the move is made
		// again on what they stored
		for (let attempt = 1; !now; attempt++) {
			const row = await ctx.elements.load(s.game);
			const bt = ctx.t.games.battleship;
			if (!row || row.kind !== battleship.kind) return refuse(bt.noGame);
			const game = startedOf(row.state);
			if (!game) return refuse(bt.noGame);
			if (ctx.user.id !== game.players[s.seat])
				return refuse(bt.notYourBoard);
			const changed = move(structuredClone(game), s, name, ctx);
			if (changed && "error" in changed) return refuse(changed.error);
			if (changed) changed.moved = ctx.now();
			if (!changed) {
				now = game;
				break;
			}
			const ok = await ctx.elements.advance(
				s.game,
				row.stage,
				changed,
				ctx.now(),
			);
			if (!ok) {
				if (attempt < MOVE_ATTEMPTS) continue;
				return refuse(bt.changed);
			}
			now = changed;
			// a game that ends from a board (the last ship sunk); Give Up is counted with
			// the game's own presses (game-metrics.ts)
			if (changed.phase === "over" && game.phase !== "over")
				gameEnded(gameName(battleship.kind), "won", row.stage + 1);
			await editGameMessage(ctx, {
				id: s.game,
				stage: row.stage + 1,
				state: changed,
			});
			// the other player's board, if it can still be edited; this one is the answer
			refreshBoards(ctx, s.game, changed, s.seat);
		}
		// this press's answer is the board: its token edits it from now on
		if (ctx.element) keepBoard(ctx, s.game, s.seat, ctx.element.id);
		const next = look(s, name);
		return { state: { ...next, seen: seen(now, s.seat) } };
	},
});
