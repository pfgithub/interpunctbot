import {
	ActionRow,
	BasicKeys,
	SampleMessage,
	button,
	componentRow,
} from "../../../lib/buttons";
import {
	CreateOpts,
	Game,
	GameInit,
	GameKind,
	HandleInteractionResponse,
} from "../../../lib/gameTypes";
import { showPlayAgainstYourselfMenu } from "./core";
import * as PS from "../../../bot/features/games/gamelib/papersoccer";

const PSGame = gamelibGameHandler(
	"PS2",
	PS.papersoccer,
	"Paper Soccer",
	(state) => [
		"== **Paper Soccer** ==\n" +
			(state
				? "⬆️ <@" +
					state.players[0].id +
					"> wins by getting the ball to the **top** of the screen.\n"
				: "") +
			(state
				? "⬇️ <@" +
					state.players[1].id +
					"> wins win by getting the ball to the **bottom** of the screen.\n"
				: "") +
			"You cannot move across a line that has already been drawn.\n" +
			"If the location you move to already has a line, you get to keep going.\n" +
			"If you get the ball stuck, your opponent wins." +
			(state?.over
				? "\n" +
					"\n" +
					"This game is over. <@" +
					state.players[state.turn].id +
					"> won (" +
					state.over.reason +
					")"
				: ""),
		[],
	],
	(key, mm, render, state) => {
		const rulesbtn = button(key(BasicKeys.rules), "Rules", "secondary", {
			emoji: { name: "rules", id: "476514294075490306", animated: false },
		});
		const ts = PS.buttonReactions;

		return {
			content: render[1],
			embeds: [],
			components: !mm
				? [componentRow([rulesbtn])]
				: [
						componentRow([
							button(key("E," + ts.aa), "↖", "secondary", {
								disabled: !mm.has(ts.aa),
							}),
							button(key("E," + ts.ba), "↑", "secondary", {
								disabled: !mm.has(ts.ba),
							}),
							button(key("E," + ts.ca), "↗️", "secondary", {
								disabled: !mm.has(ts.ca),
							}),
						]),
						componentRow([
							button(key("E," + ts.ab), "←", "secondary", {
								disabled: !mm.has(ts.ab),
							}),
							button(key("none"), " ", "secondary", {
								disabled: true,
							}),
							button(key("E," + ts.cb), "→", "secondary", {
								disabled: !mm.has(ts.cb),
							}),
						]),
						componentRow([
							button(key("E," + ts.ac), "↙", "secondary", {
								disabled: !mm.has(ts.ac),
							}),
							button(key("E," + ts.bc), "↓", "secondary", {
								disabled: !mm.has(ts.bc),
							}),
							button(key("E," + ts.cc), "↘", "secondary", {
								disabled: !mm.has(ts.cc),
							}),
						]),
						componentRow([
							rulesbtn,
							button(
								key(BasicKeys.playing.give_up),
								"Give Up",
								"deny",
								{},
							),
						]),
					],
			allowed_mentions: { parse: [] },
		};
	},
	(author_id, state) => {
		if (state.state.players[state.state.turn].id !== author_id)
			return { kind: "error", msg: "It's not your turn" };
		// other player wins
		state.state.turn += 1;
		state.state.turn %= state.state.players.length;
		state.state.over = {
			reason: "Other player gave up",
		};
		return { kind: "update_state", state: state };
	},
);

import * as utttg from "../../../bot/features/games/gamelib/ultimatetictactoe";

const UTTTGame = gamelibGameHandler(
	"UTTT",
	utttg.ultimatetictactoe,
	"Ultimate Tic Tac Toe",
	() => [
		"" +
			"- On your turn, select which board to play on (if you have a choice) and then play your x/o.\n" +
			"- When you get 3 in a row on a small board, you win that board.\n" +
			"- To win the game, win 3 small boards in a row (up/down, left/right, or diagonal)\n" +
			"- The square you play on determines which board your opponent must play on next.",
		[
			componentRow([
				{
					type: 2,
					style: 5, // URL
					label: "More Help",
					url: "https://interpunct.info/help/fun/ultimatetictactoe",
					disabled: false,
				},
			]),
		],
	],
	(key, mm, render, state) => {
		let components: ActionRow[];
		if (!mm) {
			components = [
				componentRow([
					button(key(BasicKeys.rules), "Rules", "secondary", {
						emoji: {
							name: "rules",
							id: "476514294075490306",
							animated: false,
						},
					}),
				]),
			];
		} else {
			const ts = utttg.tileset.tiles;
			const is_l2 =
				state.state.status.s === "playing"
					? state.state.status.board === "pick"
					: false;
			const bstyl = is_l2 ? "primary" : "secondary";
			components = [
				componentRow([
					button(key("E," + ts.buttons[0]), "1", bstyl, {
						disabled: !mm.has(ts.buttons[0]),
					}),
					button(key("E," + ts.buttons[1]), "2", bstyl, {
						disabled: !mm.has(ts.buttons[1]),
					}),
					button(key("E," + ts.buttons[2]), "3", bstyl, {
						disabled: !mm.has(ts.buttons[2]),
					}),
				]),
				componentRow([
					button(key("E," + ts.buttons[3]), "4", bstyl, {
						disabled: !mm.has(ts.buttons[3]),
					}),
					button(key("E," + ts.buttons[4]), "5", bstyl, {
						disabled: !mm.has(ts.buttons[4]),
					}),
					button(key("E," + ts.buttons[5]), "6", bstyl, {
						disabled: !mm.has(ts.buttons[5]),
					}),
				]),
				componentRow([
					button(key("E," + ts.buttons[6]), "7", bstyl, {
						disabled: !mm.has(ts.buttons[6]),
					}),
					button(key("E," + ts.buttons[7]), "8", bstyl, {
						disabled: !mm.has(ts.buttons[7]),
					}),
					button(key("E," + ts.buttons[8]), "9", bstyl, {
						disabled: !mm.has(ts.buttons[8]),
					}),
				]),
				componentRow([
					button(key("E," + ts.backbtn), "⎌", "primary", {
						disabled: !mm.has(ts.backbtn),
					}),
					button(key(BasicKeys.rules), "Rules", "secondary", {
						emoji: {
							name: "rules",
							id: "476514294075490306",
							animated: false,
						},
					}),
					button(
						key(BasicKeys.playing.give_up),
						"Give Up",
						"deny",
						{},
					),
				]),
			];
		}
		return {
			content: render[0],
			embeds: [],
			components,
			allowed_mentions: { parse: [] },
		};
	},
	(author_id, state) => {
		if (
			state.state.status.s === "playing" &&
			state.state.players[state.state.status.turn].id === author_id
		) {
			state.state.status = {
				s: "winner",
				winner: state.state.players[
					state.state.status.turn === "x" ? "o" : "x"
				],
				reason: "Other player gave up",
			};
			return { kind: "update_state", state };
		} else {
			return { kind: "error", msg: "You can't do that." };
		}
	},
);

import * as connect4 from "../../../bot/features/games/gamelib/connect4";

const Conn4Game = gamelibGameHandler(
	"C4",
	connect4.connect4,
	"Connect 4",
	() => [
		"" + "Try to get 4 in a row in any direction, including diagonal.",
		[],
	],
	(key, mm, render): SampleMessage => {
		let components: ActionRow[];
		if (!mm) {
			components = [
				componentRow([
					button(key(BasicKeys.rules), "Rules", "secondary", {
						emoji: {
							name: "rules",
							id: "476514294075490306",
							animated: false,
						},
					}),
				]),
			];
		} else {
			const ts = connect4.tileset.tiles;
			components = [
				componentRow([
					button(key("E," + ts.buttons[0]), "1", "secondary", {
						disabled: !mm.has(ts.buttons[0]),
					}),
					button(key("E," + ts.buttons[1]), "2", "secondary", {
						disabled: !mm.has(ts.buttons[1]),
					}),
					button(key("E," + ts.buttons[2]), "3", "secondary", {
						disabled: !mm.has(ts.buttons[2]),
					}),
					button(key("E," + ts.buttons[3]), "4", "secondary", {
						disabled: !mm.has(ts.buttons[3]),
					}),
				]),
				componentRow([
					button(key("E," + ts.buttons[4]), "5", "secondary", {
						disabled: !mm.has(ts.buttons[4]),
					}),
					button(key("E," + ts.buttons[5]), "6", "secondary", {
						disabled: !mm.has(ts.buttons[5]),
					}),
					button(key("E," + ts.buttons[6]), "7", "secondary", {
						disabled: !mm.has(ts.buttons[6]),
					}),
				]),
				componentRow([
					button(key(BasicKeys.rules), "Rules", "secondary", {
						emoji: {
							name: "rules",
							id: "476514294075490306",
							animated: false,
						},
					}),
					button(
						key(BasicKeys.playing.give_up),
						"Give Up",
						"deny",
						{},
					),
				]),
			];
		}
		return {
			content: render[0],
			embeds: [],
			components,
			allowed_mentions: { parse: [] },
		};
	},
	(author_id, state) => {
		if (
			state.state.status.s === "playing" &&
			state.state.players[state.state.turn].id === author_id
		) {
			state.state.status = {
				s: "winner",
				winner: state.state.players[
					state.state.turn === "r" ? "y" : "r"
				],
				reason: "Other player gave up",
			};
			return { kind: "update_state", state: state };
		} else {
			return { kind: "error", msg: "It's not your turn." };
		}
	},
);

// const Connect4Game = gamelibGameHandler();

import * as checkers from "../../../bot/features/games/gamelib/checkers";

const CheckersGame = gamelibGameHandler(
	"CHK",
	checkers.checkers,
	"Checkers",
	() => [
		"" + "Try to capture all your opponent's pieces.",
		[
			componentRow([
				{
					type: 2,
					style: 5, // URL
					label: "More Help",
					url: "http://www.darkfish.com/checkers/rules.html",
					disabled: false,
				},
			]),
		],
	],
	(key, mm, render) => {
		let components: ActionRow[];
		if (!mm) {
			components = [
				componentRow([
					button(key(BasicKeys.rules), "Rules", "secondary", {
						emoji: {
							name: "rules",
							id: "476514294075490306",
							animated: false,
						},
					}),
				]),
			];
		} else {
			const ts = checkers.tileset.tiles.interaction;
			components = [
				componentRow([
					button(key("E," + ts.arrows.ul), "↖", "secondary", {
						disabled: !mm.has(ts.arrows.ul),
					}),
					button(key("E," + ts.arrows.ur), "↗", "secondary", {
						disabled: !mm.has(ts.arrows.ur),
					}),
					button(key(BasicKeys.rules), "Rules", "secondary", {
						emoji: {
							name: "rules",
							id: "476514294075490306",
							animated: false,
						},
					}),
				]),
				componentRow([
					button(key("E," + ts.arrows.dl), "↙", "secondary", {
						disabled: !mm.has(ts.arrows.dl),
					}),
					button(key("E," + ts.arrows.dr), "↘", "secondary", {
						disabled: !mm.has(ts.arrows.dr),
					}),
					button(
						key(BasicKeys.playing.give_up),
						"Give Up",
						"deny",
						{},
					),
				]),
				componentRow([
					button(key("E," + ts.pieces[0]), "1", "secondary", {
						disabled: !mm.has(ts.pieces[0]),
					}),
					button(key("E," + ts.pieces[1]), "2", "secondary", {
						disabled: !mm.has(ts.pieces[1]),
					}),
					button(key("E," + ts.pieces[2]), "3", "secondary", {
						disabled: !mm.has(ts.pieces[2]),
					}),
					button(key("E," + ts.pieces[3]), "4", "secondary", {
						disabled: !mm.has(ts.pieces[3]),
					}),
				]),
				componentRow([
					button(key("E," + ts.pieces[4]), "5", "secondary", {
						disabled: !mm.has(ts.pieces[4]),
					}),
					button(key("E," + ts.pieces[5]), "6", "secondary", {
						disabled: !mm.has(ts.pieces[5]),
					}),
					button(key("E," + ts.pieces[6]), "7", "secondary", {
						disabled: !mm.has(ts.pieces[6]),
					}),
					button(key("E," + ts.pieces[7]), "8", "secondary", {
						disabled: !mm.has(ts.pieces[7]),
					}),
				]),
				componentRow([
					button(key("E," + ts.pieces[8]), "9", "secondary", {
						disabled: !mm.has(ts.pieces[8]),
					}),
					button(key("E," + ts.pieces[9]), "A", "secondary", {
						disabled: !mm.has(ts.pieces[9]),
					}),
					button(key("E," + ts.pieces[10]), "B", "secondary", {
						disabled: !mm.has(ts.pieces[10]),
					}),
					button(key("E," + ts.pieces[11]), "C", "secondary", {
						disabled: !mm.has(ts.pieces[11]),
					}),
				]),
			];
		}
		return {
			content: render[0],
			embeds: [],
			components,
			allowed_mentions: { parse: [] },
		};
	},
	(author_id, state) => {
		if (
			state.state.status.s === "winner" ||
			state.state.status.s === "tie"
		) {
			return { kind: "error", msg: "The game is over." };
		}
		if (state.state.players[state.state.status.turn].id !== author_id) {
			return { kind: "error", msg: "You can't do that." };
		}
		const nextplayer =
			state.state.players[
				state.state.status.turn === "red" ? "black" : "red"
			];
		state.state.status = {
			s: "winner",
			reason: "Other p. gave up",
			winner: nextplayer,
		};
		checkers.updateOverlay(state.state);

		return { kind: "update_state", state };
	},
);

import { GameConfig } from "../../../bot/features/games/gamelib/gamelib";

type GamelibState<T> =
	| {
			mode: "joining";
			initiator: string;
	  }
	| {
			mode: "playing";
			state: T;
	  }
	| { mode: "canceled" }
	| { mode: "unsupported" };

function gamelibGameHandler<State>(
	kind: GameKind,
	gamelibGame: GameConfig<State>,
	title: string,
	rules: (state: State | undefined) => [string, ActionRow[]],
	// (key, actions: GameOver | ActionsList)
	renderPlaying: (
		key: (a: string) => string,
		mm: ReadonlySet<string> | undefined,
		render: string[],
		state: { mode: "playing"; state: State },
	) => SampleMessage,
	handleGiveUp: (
		author_id: string,
		state: { mode: "playing"; state: State },
	) => HandleInteractionResponse<GamelibState<State>>,
): Game<GamelibState<State>> & GameInit<GamelibState<State>, [CreateOpts]> {
	type CheckersState = GamelibState<State>;

	const res: Game<CheckersState> & GameInit<CheckersState, [CreateOpts]> = {
		kind,
		init({ author_id }): CheckersState {
			return { mode: "joining", initiator: author_id };
		},
		render(state, key, info): SampleMessage {
			if (state.mode === "joining") {
				return {
					content:
						"<@" +
						state.initiator +
						"> is starting a game of " +
						title,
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
							button(key(BasicKeys.rules), "Rules", "secondary", {
								emoji: {
									name: "rules",
									id: "476514294075490306",
									animated: false,
								},
							}),
						]),
					],
					allowed_mentions: { parse: [] },
				};
			} else if (state.mode === "playing") {
				let mm: ReadonlySet<string> | undefined;
				if (gamelibGame.checkGameOver(state.state)) {
					mm = undefined;
				} else {
					const moves = gamelibGame.getMoves(state.state);
					mm = new Set(moves.map((move) => move.button));
				}
				return renderPlaying(
					key,
					mm,
					gamelibGame.render(state.state),
					state,
				);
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
			author_id,
			key_name,
		}): HandleInteractionResponse<CheckersState> {
			if (key_name === BasicKeys.rules) {
				const rulesres = rules(
					state.mode === "playing" ? state.state : undefined,
				);

				return {
					kind: "reply_hidden",
					response: {
						content: rulesres[0],
						embeds: [],
						components: rulesres[1] ?? [],
						allowed_mentions: { parse: [] },
					},
				};
			} else if (state.mode === "joining") {
				if (
					key_name === BasicKeys.joining.join ||
					key_name === BasicKeys.joining.join_anyway
				) {
					if (
						key_name !== BasicKeys.joining.join_anyway &&
						author_id === state.initiator
					) {
						return showPlayAgainstYourselfMenu(res, state);
					} else {
						return {
							kind: "update_state",
							state: {
								mode: "playing",

								state: gamelibGame.setup([
									{ id: state.initiator },
									{ id: author_id },
								]),
							},
						};
					}
				} else if (key_name === BasicKeys.joining.end) {
					if (author_id === state.initiator) {
						return {
							kind: "update_state",
							state: {
								mode: "canceled",
							},
						};
					} else {
						return {
							kind: "error",
							msg: "Only <@" + state.initiator + "> can cancel.",
						};
					}
				} else {
					return {
						kind: "error",
						msg: "Error! Unsupported " + key_name,
					};
				}
			} else if (state.mode === "playing") {
				if (gamelibGame.checkGameOver(state.state)) {
					return { kind: "error", msg: "The game is over" };
				}

				if (key_name === BasicKeys.playing.give_up) {
					return handleGiveUp(author_id, state);
				}

				if (key_name.startsWith("E,")) {
					const kbtn = key_name.replace("E,", "");
					const moves = gamelibGame.getMoves(state.state);
					const move = moves.find((mv) => mv.button === kbtn);
					if (!move)
						return { kind: "error", msg: "You can't do that." };
					if (move.player.id !== author_id)
						return { kind: "error", msg: "You can't do that." };
					return {
						kind: "update_state",
						state: {
							mode: "playing",
							state: move.apply(state.state),
						},
					};
				}

				return { kind: "error", msg: "TODO support " + key_name };
			} else if (state.mode === "canceled") {
				return { kind: "error", msg: "This game was not started." };
			} else {
				return { kind: "error", msg: "TODO support " + state.mode };
			}
		},
	};
	return res;
}

export { CheckersGame, Conn4Game, PSGame, UTTTGame };
