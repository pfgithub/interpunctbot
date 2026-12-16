// Paper soccer's rules, without Discord: the pitch is a grid of points, and each move
// draws the line between two of them.

import { createGrid, drawGrid } from "../shared/grid";
import {
	type BoardRules,
	type Move,
	type Player,
	type Status,
} from "../shared/board-rules";
import { emoji, hasEmoji } from "../../../framework";

/** A step to a neighbouring point, x then y, each as a: -1, b: 0, c: 1 ("ca": up right). */
export type Direction = "aa" | "ab" | "ac" | "ba" | "bc" | "ca" | "cb" | "cc";
/** A line to another point: `to` is its index, `active` the line's index in Pitch.connections. */
type Connection = { to: number; active: number };
type Point = {
	x: number;
	y: number;
	connections: {
		[key in Direction]: Connection | undefined;
	};
};

type Pitch = {
	points: Point[];
	/** each line between two points: whether it is drawn (the edges are from the start) */
	connections: boolean[];
};

/** Each direction's step, x then y. */
const STEPS: { readonly [D in Direction]: readonly [number, number] } = {
	aa: [-1, -1],
	ab: [-1, 0],
	ac: [-1, 1],
	ba: [0, -1],
	bc: [0, 1],
	ca: [1, -1],
	cb: [1, 0],
	cc: [1, 1],
};
const DIRECTIONS: readonly Direction[] = [
	"aa",
	"ab",
	"ac",
	"ba",
	"bc",
	"ca",
	"cb",
	"cc",
];

function directionToDiff(direction: Direction): [number, number] {
	const [dx, dy] = STEPS[direction];
	return [dx, dy];
}
/** The direction of a step to a neighbouring point. */
function diffToDirection([dx, dy]: [number, number]): Direction {
	const d = DIRECTIONS.find((k) => STEPS[k][0] === dx && STEPS[k][1] === dy);
	if (d === undefined) throw new Error(`not a step: ${dx}, ${dy}`);
	return d;
}
/** The pitch is 11 points wide and 14 high. */
const pointIndex = (x: number, y: number): number => y * 11 + x;
const inBoard = (x: number, y: number) =>
	(x >= 1 && x <= 9 && y >= 2 && y <= 12) ||
	(x >= 4 && x <= 6 && (y === 1 || y === 13));
const isEdge = (x: number, y: number) =>
	!inBoard(x + 1, y + 1) ||
	!inBoard(x + 1, y - 1) ||
	!inBoard(x - 1, y - 1) ||
	!inBoard(x - 1, y + 1);

/** Which corner of a square the ball is on: upper or bottom, then left or right; "" if none. In the order of the tiles' emoji names. */
const ballPositions = ["", "bl", "br", "ul", "ur"] as const;
type BallPosition = (typeof ballPositions)[number];

/** The corner of the square at (x, y) the ball at `ball` is on. */
function ballCorner(
	[bx, by]: readonly [number, number],
	x: number,
	y: number,
): BallPosition {
	if (by !== y && by !== y + 1) return "";
	if (bx !== x && bx !== x + 1) return "";
	return `${by === y ? "u" : "b"}${bx === x ? "l" : "r"}`;
}
/** A square between four points: the lines drawn on its sides and diagonals, and the ball. */
type DisplayTile =
	| {
			up: boolean;
			left: boolean;
			down: boolean;
			right: boolean;
			downRight: boolean;
			upRight: boolean;
			ball: BallPosition;
	  }
	| undefined;

/**
 * The pitch, with the player to move (or the winner) on their end: the top for the first
 * player, the bottom for the second.
 */
function displayBoard(state: PaperSoccer): string {
	const { board, ball } = state;
	const tiles = createGrid<DisplayTile>(8, 12, (tx, ty) => {
		const [x, y] = [tx + 1, ty + 1];
		if (
			!inBoard(x, y) ||
			!inBoard(x + 1, y) ||
			!inBoard(x, y + 1) ||
			!inBoard(x + 1, y + 1)
		)
			return undefined;
		// initBoard makes every point of the 11 by 14 grid, and every connection a
		// point has
		const ul = board.points[pointIndex(x, y)]!;
		const bl = board.points[pointIndex(x, y + 1)]!;
		const br = board.points[pointIndex(x + 1, y + 1)]!;

		return {
			up: ul.connections.cb
				? board.connections[ul.connections.cb.active]!
				: false,
			left: ul.connections.bc
				? board.connections[ul.connections.bc.active]!
				: false,
			downRight: ul.connections.cc
				? board.connections[ul.connections.cc.active]!
				: false,
			upRight: bl.connections.ca
				? board.connections[bl.connections.ca.active]!
				: false,
			down: br.connections.ab
				? board.connections[br.connections.ab.active]!
				: false,
			right: br.connections.ba
				? board.connections[br.connections.ba.active]!
				: false,
			ball: ballCorner(ball, x, y),
		};
	});
	const lines = drawGrid(tiles, (tile) => {
		if (!tile) return "⬛";

		const mode = [
			0,
			+tile.down,
			+tile.left,
			+tile.right,
			+tile.up,
			+tile.downRight,
			+tile.upRight,
			ballPositions.indexOf(tile.ball),
		];

		// ps_ and the mode's digits: ps_01111114
		const name = "ps_" + mode.join("");
		if (!hasEmoji(name))
			throw new Error("Bad tile match " + JSON.stringify(mode));
		return emoji(name);
	}).split("\n");
	// the goal rows end in three ⬛ outside the pitch: they are cut off
	for (const i of [0, lines.length - 1])
		lines[i] = lines[i]!.slice(0, lines[i]!.length - 3);
	return lines.join("\n");
}

/** Whose turn it is, or who won and why: the player whose turn it is when it ends. */
function status(state: PaperSoccer): Status {
	const player = state.players[state.turn]!.id; // turn is 0 or 1, of two players
	if (!state.over) return { turn: player };
	const loser = state.players.find((p) => p.id !== player)?.id;
	const reason =
		state.over.reason === "Got in goal"
			? "Scored a goal"
			: state.over.reason === "Other player got trapped" && loser
				? `<@${loser}> got the ball stuck`
				: state.over.reason;
	return { winner: player, reason };
}

function initBoard(): Pitch {
	const res: Pitch = {
		// every point is set below
		points: new Array<Point | undefined>(11 * 14).fill(
			undefined,
		) as Point[],
		connections: [],
	};
	/** The line from (x, y) in `direction`: the one its other end has, or a new one. */
	const connectionTo = (
		x: number,
		y: number,
		direction: Direction,
	): Connection | undefined => {
		if (!inBoard(x, y)) return undefined;
		const [dx, dy] = directionToDiff(direction);
		const [tx, ty] = [x + dx, y + dy];
		if (!inBoard(tx, ty)) return undefined;
		const to = pointIndex(tx, ty);
		const other = res.points[to];
		if (other) {
			const back = other.connections[diffToDirection([-dx, -dy])];
			if (!back) throw new Error("missing required connection?");
			return { to, active: back.active };
		}
		// a line along the edge is drawn from the start
		const edge =
			isEdge(x, y) && isEdge(tx, ty) && (x === tx) !== (y === ty);
		return { to, active: res.connections.push(edge) - 1 };
	};

	for (let y = 0; y < 14; y++) {
		for (let x = 0; x < 11; x++) {
			res.points[pointIndex(x, y)] = {
				x,
				y,
				connections: {
					aa: connectionTo(x, y, "aa"),
					ab: connectionTo(x, y, "ab"),
					ac: connectionTo(x, y, "ac"),
					ba: connectionTo(x, y, "ba"),
					bc: connectionTo(x, y, "bc"),
					ca: connectionTo(x, y, "ca"),
					cb: connectionTo(x, y, "cb"),
					cc: connectionTo(x, y, "cc"),
				},
			};
		}
	}

	return res;
}

/** Each direction's move button key (board-rules.ts Move). */
export const moveButtons: { [key in Direction]: string } = {
	aa: "↖️",
	ba: "⬆️",
	ca: "↗️",
	cb: "➡️",
	cc: "↘️",
	bc: "⬇️",
	ac: "↙️",
	ab: "⬅️",
};

export type PaperSoccer = {
	board: Pitch;
	players: Player[];
	turn: number;
	ball: [number, number];
	/** `gaveUp`: the other player gave up */
	over?: { reason: string; gaveUp?: true };
};

/**
 * The lines at (x, y) not drawn yet, counted before the line the ball came in on is drawn:
 * "all" (a new point: the turn ends), "none" (only that line: the ball is stuck) or "some"
 * (the player goes again).
 */
function freeConnections(
	state: { board: Pitch },
	x: number,
	y: number,
): "none" | "some" | "all" {
	let free = 0;
	let all = 0;

	const point = state.board.points[pointIndex(x, y)]!; // the ball is on the grid
	for (const connection of Object.values(point.connections)) {
		if (connection) {
			all += 1;
			if (!state.board.connections[connection.active]) free += 1;
		}
	}
	if (free === all) return "all";
	if (free === 1) return "none";
	return "some";
}

export const paperSoccerRules: BoardRules<PaperSoccer> = {
	setup(players) {
		return {
			board: initBoard(),
			turn: 0,
			players,
			ball: [5, 7],
		};
	},
	moves(state) {
		const moves: Move<PaperSoccer>[] = [];
		const point = state.board.points[pointIndex(...state.ball)]!; // the ball is on the grid

		for (const [direction, connection] of Object.entries(
			point.connections,
		) as [Direction, Connection | undefined][]) {
			if (!connection) continue;
			if (state.board.connections[connection.active]) continue;
			moves.push({
				button: moveButtons[direction],
				player: state.players[state.turn]!, // turn is 0 or 1, of two players
				apply: (state) => {
					const [dx, dy] = directionToDiff(direction);
					state.ball[0] += dx;
					state.ball[1] += dy;
					const free = freeConnections(state, ...state.ball);
					state.board.connections[connection.active] = true;
					if (state.ball[1] === 1) {
						// p0 wins
						state.turn = 0;
						state.over = { reason: "Got in goal" };
					} else if (state.ball[1] === 13) {
						// p1 wins
						state.turn = 1;
						state.over = { reason: "Got in goal" };
					} else if (free === "all") {
						// next turn
						state.turn += 1;
						state.turn %= state.players.length;
					} else if (free === "none") {
						// other player wins
						state.turn += 1;
						state.turn %= state.players.length;
						state.over = { reason: "Other player got trapped" };
					} else {
						// current player goes again
					}
					return state;
				},
			});
		}

		return moves;
	},
	isOver(state) {
		return !!state.over;
	},
	render: displayBoard,
	status,
};
