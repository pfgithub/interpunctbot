// Welcome and goodbye messages: the panel that sets them up, and posting them when someone
// joins or leaves.

import { slashGroup, type Feature } from "../../framework";
import { removedCommands } from "./removed";
import { docsPages } from "./docs";
import { goodbyeOnLeave, welcomeOnJoin } from "./events";
import { messagesPanel, messagesCommand, welcomeArea } from "./panel";
import { memberMessageEditor, memberMessageEditRoute } from "./message-editor";
import { memberMessagesSetup } from "./storage";

export const welcome: Feature = {
	name: "welcome",
	settingsArea: welcomeArea,
	commands: [...removedCommands, messagesCommand],
	elements: [messagesPanel],
	routes: [memberMessageEditRoute],
	slashGroups: [
		slashGroup(
			"msgs",
			"Welcome and goodbye messages, and sending, editing and pinning the bot's messages.",
		),
	],
	events: { memberAdd: welcomeOnJoin, memberRemove: goodbyeOnLeave },
	docsPages,
	setupCounts: [memberMessagesSetup],
	messageEditor: memberMessageEditor,
};
export { en as stringsEn } from "./strings.en";
