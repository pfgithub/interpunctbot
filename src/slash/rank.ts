import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const rank: SlashCommandRoute = {
	args: {
		who: opt.user("Who to rank"),
		ranks: opt.string("What ranks to give. Comma separated list."),
	},
};
