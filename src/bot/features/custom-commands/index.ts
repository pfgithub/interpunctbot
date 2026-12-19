// Custom commands: text commands a server adds (a saved reply, a quote list from pastebin,
// or a panel the panel editor saved), /command and the commands that manage them, and their
// help pages.

import { type Feature } from "../../framework";
import {
	answerAction,
	answerRoute,
	saveAction,
	saveRoute,
} from "./message-menu";
import { commands } from "./commands";
import { removedCommands } from "./removed";
import { docsPages } from "./docs";
import { savedRepliesCommand, repliesPanel, repliesArea } from "./panel";
import { runCustomCommand } from "./run";
import { customCommandsSetup } from "./storage";

export const customCommands: Feature = {
	name: "custom-commands",
	settingsArea: repliesArea,
	// /command is the panel; the other commands are text only
	commands: [savedRepliesCommand, ...removedCommands, ...commands],
	routes: [saveRoute, answerRoute],
	elements: [repliesPanel],
	messageCommands: [saveAction, answerAction],
	textFallback: runCustomCommand,
	docsPages,
	setupCounts: [customCommandsSetup],
};
export { en as stringsEn } from "./strings.en";
