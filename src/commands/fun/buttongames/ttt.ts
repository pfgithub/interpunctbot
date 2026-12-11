import {
	BasicKeys,
	SampleMessage,
	button,
	componentRow,
} from "../../../lib/buttons";
import {
	CreateOpts,
	Game,
	GameInit,
	HandleInteractionResponse,
} from "../../../lib/gameTypes";
import { showPlayAgainstYourselfMenu } from "./core";

type Grid<T> = T[][];

type TicTacToeState =
	| {
			mode: "joining";
			first_player: string;
	  }
	| {
			mode: "playing" | "won";
			board: { grid: Grid<" " | "O" | "X"> };
			player: "O" | "X";
			players: {
				O: string;
				X: string;
			};
			win?: {
				player: "X" | "O" | "Tie";
				reason: string;
			};
	  }
	| {
			mode: "canceled";
			initiator: string;
	  };
function gridSearch<GT>(
	grid: Grid<GT>,
	start: [number, number],
	cb: (
		tile: GT,
		x: number,
		y: number,
	) => [number, number] | "current" | "previous",
): { x: number; y: number; distance: number } | undefined {
	let [cx, cy] = start;
	let [x, y] = start;
	const w = grid[0].length;
	const h = grid.length;
	let i = 0;
	while (true) {
		if (i > 1000)
			throw new Error("Potentially infinite find!:(passed 1000)");
		const result =
			cx >= w || cx < 0 || cy >= h || cy < 0
				? "previous" // search will now automatically end when off board
				: cb(grid[cy][cx], cx, cy);
		if (result === "previous")
			if (i === 0) return undefined;
			else return { x, y, distance: i };
		[x, y] = [cx, cy];
		i++;
		if (result === "current") return { x, y, distance: i };
		[cx, cy] = result;
	}
}
function tttDetectWin(
	grid: Grid<" " | "O" | "X">,
	placedX: number,
	placedY: number,
): boolean {
	const checks: [number, number][] = [
		[-1, -1],
		[-1, 0],
		[-1, 1],
		[0, -1],
	];
	const tile = grid[placedY][placedX];
	if (tile === " ") throw new Error("checkWin called at invalid location");
	for (const check of checks) {
		const downmost = gridSearch(grid, [placedX, placedY], (tileh, x, y) => {
			if (tileh !== tile) return "previous";
			return [x + check[0], y + check[1]];
		});
		if (!downmost) throw new Error("tile was not found but it must be");
		const upmost = gridSearch(
			grid,
			[downmost.x, downmost.y],
			(tileh, x, y) => {
				if (tileh !== tile) return "previous";
				return [x - check[0], y - check[1]];
			},
		);
		if (!upmost) throw new Error("tile was not found but it must be 2");
		if (upmost.distance >= 3) return true;
	}
	return false;
}
function tttDetectTie(grid: Grid<" " | "O" | "X">): boolean {
	return grid.every((l) => l.every((t) => t !== " "));
}

const TTTGame: Game<TicTacToeState> & GameInit<TicTacToeState, [CreateOpts]> = {
	kind: "TTT",
	init({ author_id }): TicTacToeState {
		return { mode: "joining", first_player: author_id };
	},
	render(state, key, info): SampleMessage {
		if (state.mode === "joining") {
			return {
				content:
					"<@" +
					state.first_player +
					"> is starting a game of Tic Tac Toe",
				embeds: [],
				components: [
					componentRow([
						button(
							key(BasicKeys.joining.join),
							"Join Game",
							"accept",
							{},
						),
						button(
							key(BasicKeys.joining.end),
							"Cancel",
							"deny",
							{},
						),
					]),
				],
				allowed_mentions: { parse: [] },
			};
		} else if (state.mode === "playing" || state.mode === "won") {
			return {
				content:
					state.mode === "playing"
						? "It's your turn <@" +
							state.players[state.player] +
							">, You are " +
							state.player
						: state.mode === "won"
							? state.win
								? (state.win.player === "Tie"
										? "There was a tie. "
										: "<@" +
											state.players[state.win.player] +
											"> won!") +
									" (" +
									state.win.reason +
									"). Players: X <@" +
									state.players.X +
									">, O: <@" +
									state.players.O +
									">"
								: "Someone won but I'm not sure who."
							: "never",
				embeds: [],
				components: [
					...state.board.grid.map((yr, y) =>
						componentRow(
							yr.map((tile, x) =>
								button(
									key("T," + x + "," + y),
									tile,
									(
										{
											" ": "secondary",
											X: "primary",
											O: "accept",
										} as const
									)[tile],
									{},
								),
							),
						),
					),
					...(state.mode === "playing"
						? [
								componentRow([
									button(
										key(BasicKeys.playing.give_up),
										"Give Up",
										"deny",
										{},
									),
								]),
							]
						: []),
				],
				allowed_mentions: { parse: [] },
			};
		} else if (state.mode === "canceled") {
			return {
				content: "Canceled game.",
				embeds: [],
				components: [],
				allowed_mentions: { parse: [] },
			};
		} else {
			return {
				content: "Unsupported " + state.mode,
				embeds: [],
				components: [],
				allowed_mentions: { parse: [] },
			};
		}
	},
	handleInteraction({
		state,
		key_name,
		author_id,
	}): HandleInteractionResponse<TicTacToeState> {
		if (state.mode === "joining") {
			if (
				key_name === BasicKeys.joining.join ||
				key_name === BasicKeys.joining.join_anyway
			) {
				if (
					key_name !== BasicKeys.joining.join_anyway &&
					author_id === state.first_player
				) {
					return showPlayAgainstYourselfMenu(TTTGame, state);
				} else {
					return {
						kind: "update_state",
						state: {
							mode: "playing",
							// initiator: state.first_player,
							board: {
								grid: [
									[" ", " ", " "],
									[" ", " ", " "],
									[" ", " ", " "],
								],
							},
							player: "X",
							players: {
								X: state.first_player,
								O: author_id,
							},
						},
					};
				}
			} else if (key_name === BasicKeys.joining.end) {
				if (author_id === state.first_player) {
					return {
						kind: "update_state",
						state: {
							mode: "canceled",
							initiator: state.first_player,
						},
					};
				} else {
					return {
						kind: "error",
						msg: "Only <@" + state.first_player + "> can cancel.",
					};
				}
			} else {
				return { kind: "error", msg: "Error! Unsupported " + key_name };
			}
		} else if (state.mode === "playing") {
			if (author_id !== state.players[state.player]) {
				if (
					state.players.X !== author_id &&
					state.players.O !== author_id
				) {
					return { kind: "error", msg: "You're not in this game" };
				}
				return { kind: "error", msg: "It's not your turn" };
			}
			if (key_name.startsWith("T,")) {
				const [, tx, ty] = key_name.split(",") as [
					string,
					string,
					string,
				];
				if (state.board.grid[+ty][+tx] !== " ")
					return {
						kind: "error",
						msg: "You must click an empty tile",
					};
				state.board.grid[+ty][+tx] = state.player;
				if (tttDetectWin(state.board.grid, +tx, +ty)) {
					return {
						kind: "update_state",
						state: {
							...state,
							mode: "won",
							win: {
								player: state.player,
								reason: "Three in a row",
							},
						},
					};
				} else if (tttDetectTie(state.board.grid)) {
					return {
						kind: "update_state",
						state: {
							...state,
							mode: "won",
							win: {
								player: "Tie",
								reason: "All spaces filled",
							},
						},
					};
				}
				return {
					kind: "update_state",
					state: {
						...state,
						mode: "playing",
						player: advanceTTTPlayer(state.player),
					},
				};
			} else if (key_name === BasicKeys.playing.give_up) {
				return {
					kind: "update_state",
					state: {
						...state,
						mode: "won",
						win: {
							player: advanceTTTPlayer(state.player),
							reason: "Other player gave up.",
						},
					},
				};
			} else {
				return { kind: "error", msg: "Error! Unsupported " + key_name };
			}
		} else if (state.mode === "won") {
			return { kind: "error", msg: "This game is over." };
		} else if (state.mode === "canceled") {
			return { kind: "error", msg: "This game was not started." };
		} else {
			return { kind: "error", msg: "TODO support " + state.mode };
		}

		// if(info.raw_interaction) {
		//     await info.raw_interaction.replyHiddenHideCommand("Interaction "+custom_id);
		// }

		// if(info.raw_interaction) {
		//     await info.raw_interaction.accept();
		// }
	},
};
function advanceTTTPlayer(player: "X" | "O"): "O" | "X" {
	return ({ X: "O", O: "X" } as const)[player];
}

export { TTTGame };
