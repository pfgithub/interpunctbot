// Autoban: ban members who join with certain words in their name: the /settings page
// (panel.ts), and the ban on join with its notice and Unban (join.ts: a member-add hook,
// which runs before welcome's: see features/list.ts).

import type { Feature } from "../../framework";
import { docsPages } from "./docs";
import { autobanCommand, autobanPanel, autobanArea } from "./panel";
import { removedCommands } from "./removed";
import { autobanOnJoin, noticeRoutes } from "./join";
import { autobanSetup } from "./storage";

export const autoban: Feature = {
	name: "autoban",
	settingsArea: autobanArea,
	commands: [autobanCommand, ...removedCommands],
	elements: [autobanPanel],
	routes: noticeRoutes,
	events: { memberAdd: autobanOnJoin },
	docsPages,
	setupCounts: [autobanSetup],
};
export { en as stringsEn } from "./strings.en";
