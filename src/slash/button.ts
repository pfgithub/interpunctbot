import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const button: SlashCommandRoute = {
	description: "create buttons",
	subcommands: {
		role: {
			route: "grantrolebtn",
			args: {
				name: opt.string("Button text"),
				role: opt.role("Role to give"),
			},
		},
	},
};
