// Autoban: ban members who join with certain words in their name: the /settings page
// (panel.ts), and the ban on join (a member-add hook, which runs before welcome's: see
// features/index.ts).

import type { Feature } from "../../framework";
import { autobanHelp } from "./docs";
import { autobanCommand, autobanPanel, movedCommands } from "./panel";
import { autobanOnJoin } from "./join";
import { autobanSetup } from "./storage";

export const autoban: Feature = {
	name: "autoban",
	commands: [autobanCommand, ...movedCommands],
	elements: [autobanPanel],
	events: { memberAdd: autobanOnJoin },
	docsPages: [autobanHelp],
	setupCounts: [autobanSetup],
};
