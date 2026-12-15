// Welcome and goodbye messages: the panel that sets them up, and posting them when someone
// joins or leaves.

import { slashGroup, type Feature } from "../../framework";
import { commands } from "./commands";
import { messagesPage } from "./docs";
import { goodbyeOnLeave, welcomeOnJoin } from "./events";
import {
	memberMessageEditor,
	memberMessageEditRoute,
	messagesPanel,
	messagesCommand,
} from "./panel";
import { memberMessagesSetup } from "./storage";

export const welcome: Feature = {
	name: "welcome",
	commands: [...commands, messagesCommand],
	elements: [messagesPanel],
	routes: [memberMessageEditRoute],
	slashGroups: [
		slashGroup(
			"msgs",
			"Welcome and goodbye messages, and sending, editing and pinning the bot's messages.",
		),
	],
	events: { memberAdd: welcomeOnJoin, memberRemove: goodbyeOnLeave },
	docsPages: [messagesPage],
	setupCounts: [memberMessagesSetup],
	messageEditor: memberMessageEditor,
};
