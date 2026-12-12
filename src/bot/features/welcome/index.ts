// Welcome and goodbye messages: the commands that set them, and posting them when someone
// joins or leaves.

import { slashGroup, type Feature } from "../../framework";
import { commands } from "./commands";
import { messagesPage } from "./docs";
import { goodbyeOnLeave, welcomeOnJoin } from "./events";
import { messagesPanel, panelCommand } from "./panel";

export const welcome: Feature = {
	name: "welcome",
	commands: [...commands, panelCommand],
	elements: [messagesPanel],
	slashGroups: [
		slashGroup("msgs", "Configure messages"),
		slashGroup("msgs user_join", "Set/remove join message"),
		slashGroup("msgs user_leave", "Set/remove leave message"),
	],
	events: { memberAdd: welcomeOnJoin, memberRemove: goodbyeOnLeave },
	docsPages: [messagesPage],
};
