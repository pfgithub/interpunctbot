// Custom commands: text commands a server adds (a text, a quote list from pastebin, or a
// panel the panel editor saved), /command and the commands that manage them, and their
// help pages.

import { slashGroup, type Feature } from "../../framework";
import { commands } from "./commands";
import { pages } from "./pages";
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
	docsPages: pages,
};
