// Autodelete: rules that delete matching messages after a while. The commands are here;
// the handler that deletes is still the old code's.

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
