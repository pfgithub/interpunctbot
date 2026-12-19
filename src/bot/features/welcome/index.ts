// Welcome and goodbye messages: the panel that sets them up, and posting them when someone
// joins or leaves.

import { type Feature } from "../../framework";
import { movedSlashCommands, removedCommands } from "./removed";
import { docsPages } from "./docs";
import { goodbyeOnLeave, welcomeOnJoin } from "./events";
import { messagesPanel, welcomeCommand, welcomeArea } from "./panel";
import { memberMessageEditor, memberMessageEditRoute } from "./message-editor";
import { memberMessagesSetup } from "./storage";

export const welcome: Feature = {
	name: "welcome",
	settingsArea: welcomeArea,
	commands: [...removedCommands, welcomeCommand],
	movedSlash: movedSlashCommands,
	elements: [messagesPanel],
	routes: [memberMessageEditRoute],
	events: { memberAdd: welcomeOnJoin, memberRemove: goodbyeOnLeave },
	docsPages,
	setupCounts: [memberMessagesSetup],
	messageEditor: memberMessageEditor,
};
export { en as stringsEn } from "./strings.en";
