// Autodelete: rules that delete matching messages after a while. The slash commands are
// here; the text commands and the handler that deletes are still the old code's.

import { slashGroup, type Feature } from "../../framework";
import { commands } from "./commands";

export const autodelete: Feature = {
	name: "autodelete",
	commands,
	slashGroups: [
		slashGroup(
			"autodelete",
			"Delete messages automatically by channel, user, role or prefix.",
		),
		slashGroup(
			"autodelete add",
			"Add a rule that deletes certain messages a set time after they're sent.",
		),
	],
};
