// Autodelete: rules that delete matching messages after a while, and autopublish rules,
// stored with them. The commands are here; the handler that applies them (handler.ts) runs on
// its own MESSAGE_CREATE listener, wired in src/bot/main.ts.

import { slashGroup, type Feature } from "../../framework";
import { autopublishCommands } from "./autopublish";
import { commands } from "./commands";
import { docsPages } from "./docs";
import { removedCommands } from "./removed";

export const autodelete: Feature = {
	name: "autodelete",
	commands: [...commands, ...autopublishCommands, ...removedCommands],
	slashGroups: [
		slashGroup(
			"autodelete",
			"Delete messages automatically by channel, user, role or prefix.",
		),
		slashGroup(
			"autodelete add",
			"Add a rule that deletes certain messages a set time after they're sent.",
		),
		slashGroup("autopublish", "Automatically publish announcements"),
	],
	docsPages,
};
