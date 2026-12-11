import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const give: SlashCommandRoute = {
	// TODO: give these default_permission 0 and only give permission when needed.
	// also: link to them with slash command mentions.
	// > except admins
	// this is annoying. how do we disable a command for admins too?
	// - we could make them guild commands and add/remove them when needed. doesn't seem right though.
	description: "only use these when prompted",
	subcommands: {
		text: { route: "givetext", args: { text: opt.string("Text") } },
		role: { route: "giverole", args: { role: opt.role("Role") } },
		emoji: { route: "giveemoji", args: { emoji: opt.string("Emoji") } },
	},
};
