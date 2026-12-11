import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const help: SlashCommandRoute = {
	args: {
		command: opt.optional(opt.string("Command/page to get help for")),
	},
};
