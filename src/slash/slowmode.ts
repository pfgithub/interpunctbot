import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const slowmode: SlashCommandRoute = {
	description: "Configure slowmode",
	subcommands: {
		set: {
			route: "slowmode set",
			args: {
				channel: opt.channel("Channel to set slowmode in"),
				duration: opt.string(
					"How long to set slowmode. Min: 1s, Max: 6h",
				),
			},
		},
	},
};
