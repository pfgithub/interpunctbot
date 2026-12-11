import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const play: SlashCommandRoute = {
	description: "Play a game",
	subcommands: {
		tictactoe: {},
		checkers: {},
		circlegame: {},
		papersoccer: {},
		ultimatetictactoe: {},
		infinitetictactoe: {},
		connect4: {},
		trivia: {},
		randomword: {
			args: {
				custom_word: opt.optional(
					opt.string("A custom word. Costs 5 trophies."),
				),
			},
		},
		goi: {},
	},
};
