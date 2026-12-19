// Custom commands: text commands a server adds (a saved reply, a quote list from pastebin,
// or a panel the panel editor saved), /savedreplies and the commands that manage them, /reply
// that runs them, and their help pages.

import { type Feature } from "../../framework";
import {
	answerAction,
	answerRoute,
	saveAction,
	saveRoute,
} from "./message-menu";
import { commands } from "./commands";
import { movedSlashCommands, removedCommands } from "./removed";
import { docsPages } from "./docs";
import { savedRepliesCommand, repliesPanel, repliesArea } from "./panel";
import { replyCommand } from "./reply";
import { runCustomCommand } from "./run";
import { customCommandsSetup } from "./storage";

export const customCommands: Feature = {
	name: "custom-commands",
	settingsArea: repliesArea,
	// /savedreplies is the panel, /reply runs one; the other commands are text only
	commands: [
		savedRepliesCommand,
		replyCommand,
		...removedCommands,
		...commands,
	],
	movedSlash: movedSlashCommands,
	routes: [saveRoute, answerRoute],
	elements: [repliesPanel],
	messageCommands: [saveAction, answerAction],
	textFallback: runCustomCommand,
	docsPages,
	setupCounts: [customCommandsSetup],
};
export { en as stringsEn } from "./strings.en";
