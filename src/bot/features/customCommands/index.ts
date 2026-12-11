// Custom commands: text commands a server adds (a text, a quote list from pastebin, or a
// panel the panel editor saved), /command and the commands that manage them. Their two
// help pages (/help/customcommands, /help/customcommands/quotes) are still registered by
// src/commands/customcommands.ts until features can have docs pages of their own.

import { slashGroup, type Feature } from "../../framework";
import { commands } from "./commands";
import { runCustomCommand } from "./run";

export const customCommands: Feature = {
	name: "customCommands",
	commands,
	slashGroups: [
		slashGroup(
			"command",
			"Add, remove and list the server's custom commands.",
		),
	],
	textFallback: runCustomCommand,
};
