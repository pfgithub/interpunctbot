import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const panel: SlashCommandRoute = {
	description: "create button panels",
	subcommands: {
		new: { route: "newpanel" },
		edit: {
			route: "editpanel",
			args: { name: opt.optional(opt.string("Panel name")) },
		},
		send: {
			route: "sendpanel",
			args: { name: opt.optional(opt.string("Panel name")) },
		},
	},
};
