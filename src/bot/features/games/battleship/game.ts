// Battleship for two players, with hidden boards. The game is a public message in the
// channel: who plays, whose turn it is and what the last shot hit, never where the ships
// are. Each player sees their own board in a message only they see (Your board): they
// place their ships there, then fire at the other player's board. A board press changes
// the game's row and edits the public message.
//
// The private messages can't be edited by the bot later, so a board shows the game as it
// was at its last press; ↻ Refresh (or any button) brings it up to date. If editing the public
// message fails, a press on it redraws it first.

import type { ChannelId, MessageId } from "../../../../lib/snowflake";
import { playersLine, resultLine, turnLine } from "../shared/game-over";
import { boardMessage } from "../shared/board-view";
import { GAME_KINDS, OTHER_KINDS } from "../shared/kinds";
import { element, type Ctx, type Row } from "../../../framework";
import { logger } from "../../../../observability/log";
import { gameEnded } from "../../../../observability/bot-metrics";
import { gameName } from "../game-metrics";
import { drawGrid, createGrid, type Grid } from "../shared/grid";
import {
	GAVE_UP_REASON,
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	answerPrivately,
	buttonNameCodec,
	gameMessage,
	refuse,
	type Game,
	type GameUpdate,
	unsupported,
} from "../shared/game";
import {
	gameButton,
	rulesButton,
	giveUpButton,
	type ButtonStyle,
} from "../shared/buttons";
import {
	joining,
	notInGame,
	over,
	seatOf,
	stagePress,
	stageView,
	type Joining,
	type Lobby,
	type Stage,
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

export type BattleshipState =
	| ({ phase: "joining" } & Joining)
	| { phase: "canceled"; by?: string }
	| {
			phase: "placing" | "playing" | "over";
			players: [string, string];
			grids: [ShipGrid, ShipGrid];
			ready: [boolean, boolean];
			/** whose turn it is to fire */
			turn: Seat;
			/** the last thing that happened, for everyone */
			last?: string;
			/** `gaveUp`: the other player gave up */
			winner?: { seat: Seat; reason: string; gaveUp?: true };
			/** the public message, edited when a player acts on their board */
			message?: { channel: ChannelId; id: MessageId };
			/** the game is over and a rematch was posted */
			rematch?: true;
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
	last?: string;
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

const RULES =
	"Each player places five ships on their own board, which only they see, then presses Ready.\n" +
	"Then you take turns firing at the other player's board: pick a letter and a number, then press Fire!\n" +
	"Hit every square of a ship to sink it. Sink all five ships to win.";

export const battleshipLobby: Lobby<BattleshipState> = {
	title: "Battleship",
	goal: "Sink the other player's ships before they sink yours.",
	rules: true,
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
	}),
	canceled: (_, by) => ({ phase: "canceled", by }),
};

function stageOf(state: BattleshipState): Stage<BattleshipState> {
	if (state.phase === "joining")
		return { is: "joining", seat: seatOf(state) };
	if (state.phase === "canceled") return { is: "canceled", by: state.by };
	if (state.phase !== "over") return { is: "playing" };
	return overStage(state, state.players);
}

/** The public message: never where the ships are. */
function renderGame(state: BattleshipState) {
	const stage = stageOf(state);
	// stageView draws both
	if (state.phase === "joining" || state.phase === "canceled")
		return stageView(battleshipLobby, stage)!;
	const [a, b] = state.players;
	const lines: string[] = [];
	if (state.last) lines.push(state.last);
	if (state.phase === "placing")
		for (const seat of [0, 1] as const)
			lines.push(
				`<@${state.players[seat]}>: ${state.ready[seat] ? "ready" : "placing ships"}`,
			);
	if (state.phase !== "placing")
		lines.push(
			`Ships left: <@${a}> ${shipsLeft(state.grids[0])}, <@${b}> ${shipsLeft(state.grids[1])}`,
		);
	let headline: string;
	if (state.phase === "over") {
		const w = state.winner!;
		headline = resultLine(state.players[w.seat], w.reason, state.players);
	} else if (state.phase === "placing")
		headline = "Both players place their ships.";
	else headline = turnLine(state.players[state.turn]);
	const rows = [
		[
			gameButton("board", "Your board", "primary"),
			rulesButton(),
			...(state.phase === "over" ? [] : [giveUpButton()]),
		],
	];
	return boardMessage(
		{
			title: battleshipLobby.title,
			status: headline,
			board: lines.join("\n"),
			players: playersLine([{ id: a }, { id: b }]),
			hint:
				state.phase === "placing"
					? "Press Your board to place your ships. Only you see your board."
					: "Press Your board to fire. Only you see your board.",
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
		if (name === "rules") return answerPrivately(RULES);
		const shared = await stagePress(ctx, {
			game: battleship,
			lobby: battleshipLobby,
			state,
			stage: stageOf(state),
			name,
		});
		if (shared) return shared;
		if (state.phase === "joining" || state.phase === "canceled")
			return over();
		const seat = seatIn(state, by);
		if (seat === undefined) return notInGame(state.players);
		if (name === "board")
			return {
				response: await battleshipPlayerBoard.create(
					ctx,
					{
						game: ctx.element!.id,
						seat,
						view: state.phase === "playing" ? "theirs" : "mine",
						crosshair: {},
						seen: seen(state, seat),
					},
					{ visibility: "private" },
				),
			};
		if (name === "give_up") {
			if (state.phase === "over") return over();
			return {
				state: {
					...state,
					phase: "over",
					winner: {
						seat: other(seat),
						reason: GAVE_UP_REASON,
						gaveUp: true,
					},
				},
			};
		}
		return unsupported();
	},
});

// ---------------------------------------------------------------- a player's board

/** The grid with its letters and numbers, in the colours of the board setup. */
function drawPlayerGrid(s: BattleshipPlayerBoardState): string {
	const { crosshair } = s;
	const placingShip = s.placing?.ship;
	const grid = createGrid(SIZE + 1, SIZE + 1, (x, y) => ({
		x: x - 1,
		y: y - 1,
	}));
	return drawGrid(grid, ({ x, y }) => {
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
}

const lowerFirst = (text: string) =>
	text.charAt(0).toLowerCase() + text.slice(1);

function status(s: BattleshipPlayerBoardState): string {
	const v = s.seen;
	const opponent = `<@${v.opponent}>`;
	if (v.phase === "over") {
		const gaveUp = v.reason === GAVE_UP_REASON;
		if (v.won)
			return gaveUp
				? `🏆 You won: ${opponent} gave up.`
				: `🏆 You won: ${lowerFirst(v.reason ?? "")}.`;
		return gaveUp
			? `🏆 ${opponent} won: you gave up.`
			: `🏆 ${opponent} won: ${lowerFirst(v.reason ?? "")}.`;
	}
	if (v.phase === "placing") {
		if (v.ready[0])
			return `Ready. Waiting for ${opponent} to place their ships.`;
		const left = FLEET.filter((ship) => !placed(v.mine).has(ship));
		return left.length
			? "Place your ships: pick a letter and a number, then Place Ship. Left: " +
					left.map((ship) => SHIPS[ship].name).join(", ")
			: "Every ship is placed: press Ready.";
	}
	if (!v.myTurn) return `Waiting for ${opponent} to fire.`;
	return s.view === "theirs"
		? "Your turn: pick a letter and a number on their board, then Fire!"
		: "Your turn: go to their board to fire.";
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

function renderBoard(s: BattleshipPlayerBoardState) {
	const title = s.view === "mine" ? "**Your board**" : "**Their board**";
	const content = [title, status(s), ...(s.seen.last ? [s.seen.last] : [])]
		.join("\n")
		.concat("\n", drawPlayerGrid(s));
	const { crosshair } = s;
	const aimed = crosshair.x !== undefined && crosshair.y !== undefined;
	if (s.placing) {
		const ship = s.placing.ship;
		return gameMessage(content, [
			[gameButton("back", "< Back", "secondary")],
			FLEET.map((n) =>
				gameButton(
					buttonName(SHIP, n),
					SHIPS[n].color.repeat(SHIPS[n].length),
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
					label,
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
			"Go to " + (s.view === "mine" ? "their" : "your") + " board",
			"secondary",
		),
	];
	if (s.view === "mine" && v.phase === "placing" && !v.ready[0])
		actions.push(
			gameButton("ships", "Place Ship", "primary", { disabled: !aimed }),
			gameButton("ready", "Ready", "accept", {
				disabled: placed(v.mine).size !== FLEET.length,
			}),
		);
	if (s.view === "theirs" && v.phase === "playing")
		actions.push(
			gameButton("fire", "Fire!", "deny", {
				disabled:
					!v.myTurn ||
					!aimed ||
					// aimed: both are set, by the 0 to 9 buttons
					v.theirs.tiles[crosshair.y!]![crosshair.x!]!.attacked,
			}),
		);
	actions.push(gameButton("refresh", "↻ Refresh", "secondary"));
	const axis = (mode: "x" | "y", n: number) =>
		gameButton(
			buttonName(AXIS, mode, n),
			mode === "x" ? String.fromCharCode(0x41 + n) : String((n + 1) % 10),
			crosshair[mode] === n ? "primary" : "secondary",
		);
	const five = (mode: "x" | "y", from: number) =>
		[0, 1, 2, 3, 4].map((i) => axis(mode, from + i));
	return gameMessage(content, [
		actions,
		five("x", 0),
		five("x", 5),
		five("y", 0),
		five("y", 5),
	]);
}

/** A change to the game, or an answer instead; undefined: the game doesn't change. */
type Move = Started | { error: string } | undefined;

/** What a press on board `s` does to `game` (a copy, free to change). */
function move(
	game: Started,
	s: BattleshipPlayerBoardState,
	name: string,
): Move {
	const direction = pairOf(name, PUT);
	if (direction) return putShip(game, s, direction);
	if (name === "ready") return ready(game, s.seat);
	if (name === "fire") return fireAt(game, s);
	return undefined;
}

/** Puts the ship being placed at the crosshair, facing `direction`. */
function putShip(
	game: Started,
	s: BattleshipPlayerBoardState,
	direction: readonly [number, number],
): Move {
	const { x, y } = s.crosshair;
	if (game.phase !== "placing" || game.ready[s.seat] || !s.placing?.ship)
		return { error: "You can't move your ships now." };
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
		return { error: "That ship doesn't fit there." };
	return game;
}

/** The player is done placing; the game starts when both are. */
function ready(game: Started, seat: Seat): Move {
	if (game.phase !== "placing" || game.ready[seat]) return undefined;
	if (placed(game.grids[seat]).size !== FLEET.length)
		return { error: "Place all five ships first." };
	game.ready[seat] = true;
	if (game.ready[other(seat)]) {
		game.phase = "playing";
		game.turn = 0;
		game.last = "Both players are ready.";
	}
	return game;
}

/** Fires at the crosshair on the other player's grid. */
function fireAt(game: Started, s: BattleshipPlayerBoardState): Move {
	const { seat } = s;
	const { x, y } = s.crosshair;
	if (game.phase !== "playing") return { error: "You can't fire now." };
	if (game.turn !== seat)
		return {
			error: `It's <@${game.players[other(seat)]}>'s turn. Wait for them to move.`,
		};
	if (x === undefined || y === undefined)
		return { error: "Pick a letter and a number first." };
	const target = game.grids[other(seat)];
	// the crosshair is set by the 0 to 9 buttons, inside the grid
	if (target.tiles[y]![x]!.attacked)
		return { error: "You already fired there." };
	const shot = fireShot(target, x, y);
	const at = `<@${game.players[seat]}> fired at ${squareName(x, y)}: `;
	if (shot.result === "miss") game.last = at + "miss.";
	else if (shot.result === "hit") game.last = at + "hit!";
	else if (shot.result === "sunk")
		game.last = at + `hit and sank the ${SHIPS[shot.ship].name}!`;
	else {
		game.last =
			at + `hit and sank the ${SHIPS[shot.ship].name}, the last ship!`;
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
			if (!row || row.kind !== battleship.kind)
				return refuse("This game no longer exists.");
			const game = startedOf(row.state);
			if (!game) return refuse("This game no longer exists.");
			if (ctx.user.id !== game.players[s.seat])
				return refuse("This isn't your board.");
			const changed = move(structuredClone(game), s, name);
			if (changed && "error" in changed) return refuse(changed.error);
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
				return refuse("The game changed while you pressed: try again.");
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
		}
		const next = look(s, name);
		return { state: { ...next, seen: seen(now, s.seat) } };
	},
});
