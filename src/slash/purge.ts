import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const purge: SlashCommandRoute = {
	args: { count: opt.integer("Number of messages to purge") },
};
