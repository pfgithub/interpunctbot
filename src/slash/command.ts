import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const command: SlashCommandRoute = {
	description: "manage custom commands",
	subcommands: {
		add: {
			route: "command add",
			args: {
				name: opt.string("Command name"),
				message: opt.string("What to say when the command is used"),
			},
		},
		remove: {
			route: "command remove",
			args: { name: opt.string("Command name") },
		},
		list: { route: "command list" },
	},
};
