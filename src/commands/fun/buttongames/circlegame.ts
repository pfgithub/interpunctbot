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

type Circle = "O" | "X" | " ";
type CirclegameState =
	| {
			mode: "joining";
			initiator: string;
	  }
	| {
			mode: "playing";
			over?: {
				winner: "O" | "X" | "Tie";
				reason: string;
			};
			lines: Circle[][];
			player: "O" | "X";
			players: {
				O: string;
				X: string;
			};
			// ooo! change the colors of the removed circles based on
			// who removed them! that'd be neat
	  }
	| {
			mode: "canceled";
	  }
	| { mode: "__never__" };
const CGGame: Game<CirclegameState> & GameInit<CirclegameState, [CreateOpts]> =
	{
		kind: "CG",
		init({ author_id }): CirclegameState {
			return { mode: "joining", initiator: author_id };
		},
		render(state, key, info): SampleMessage {
			if (state.mode === "joining") {
				return {
					content:
						"<@" + state.initiator + "> is starting a circle game",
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
			} else if (state.mode === "playing") {
				return {
					content: !state.over
						? "It's your turn <@" +
							state.players[state.player] +
							">\n" +
							"Try to be the last player to take a circle."
						: (state.over.winner === "Tie"
								? "There was a tie. (" +
									state.over.reason +
									"). "
								: "<@" +
									state.players[state.over.winner] +
									"> won!") +
							" (" +
							state.over.reason +
							"). Players: <@" +
							state.players.X +
							">, <@" +
							state.players.O +
							">",
					embeds: [],
					components: [
						...state.lines.map((yr, y) => {
							const vc = yr.filter((itm) => itm === " ").length;
							return componentRow([
								...yr.map((tile, x) =>
									button(
										key("C," + (vc - x) + "," + y),
										tile === " "
											? "\u200b" + (vc - x)
											: " ",
										(
											{
												" ": "secondary",
												X: "primary",
												O: "accept",
											} as const
										)[tile],
										{
											disabled:
												tile === " " ? false : true,
										},
									),
								),
								...(y === 0 && !state.over
									? [
											button(
												key(BasicKeys.playing.give_up),
												"Give Up",
												"deny",
												{},
											),
										]
									: []),
							]);
						}),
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
			author_id,
			key_name,
		}): HandleInteractionResponse<CirclegameState> {
			if (state.mode === "joining") {
				if (
					key_name === BasicKeys.joining.join ||
					key_name === BasicKeys.joining.join_anyway
				) {
					if (
						key_name !== BasicKeys.joining.join_anyway &&
						author_id === state.initiator
					) {
						return showPlayAgainstYourselfMenu(CGGame, state);
					} else {
						return {
							kind: "update_state",
							state: {
								mode: "playing",
								lines: [
									[" "],
									[" ", " "],
									[" ", " ", " "],
									[" ", " ", " ", " "],
									[" ", " ", " ", " ", " "],
								],
								player: "X",
								players: {
									X: state.initiator,
									O: author_id,
								},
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
				if (state.over)
					return { kind: "error", msg: "This game is over." };
				if (author_id !== state.players[state.player]) {
					if (
						state.players.X !== author_id &&
						state.players.O !== author_id
					) {
						return {
							kind: "error",
							msg: "You're not in this game",
						};
					}
					return { kind: "error", msg: "It's not your turn" };
				}
				if (key_name.startsWith("C,")) {
					const [, tc, ty] = key_name.split(",") as [
						string,
						string,
						string,
					];

					const line = state.lines[+ty];
					const index = line.lastIndexOf(" ") + 1;
					for (let i = Math.max(0, index - +tc); i < index; i++) {
						line[i] = state.player;
					}

					if (
						state.lines.every(
							(sline) => sline.lastIndexOf(" ") === -1,
						)
					) {
						return {
							kind: "update_state",
							state: {
								...state,
								over: {
									winner: state.player,
									reason: "Took the last circle",
								},
							},
						};
					}

					return {
						kind: "update_state",
						state: {
							...state,
							player: advanceCGPlayer(state.player),
						},
					};
					return { kind: "error", msg: "TODO: " + tc + ", " + ty };
				} else if (key_name === BasicKeys.playing.give_up) {
					return {
						kind: "update_state",
						state: {
							...state,
							mode: "playing",
							over: {
								winner: advanceCGPlayer(state.player),
								reason: "Other player gave up.",
							},
						},
					};
				} else {
					return {
						kind: "error",
						msg: "Error! Unsupported " + key_name,
					};
				}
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
function advanceCGPlayer(player: "X" | "O"): "O" | "X" {
	return ({ X: "O", O: "X" } as const)[player];
}

export { CGGame };
