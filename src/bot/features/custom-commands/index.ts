// Custom commands: text commands a server adds (a text, a quote list from pastebin, or a
// panel the panel editor saved), /command and the commands that manage them, and their
// help pages.

import { type Feature } from "../../framework";
import {
	answerAction,
	answerRoute,
	saveAction,
	saveRoute,
} from "./message-menu";
import { commands } from "./commands";
import { pages } from "./docs";
import { panelCommand, repliesPanel } from "./panel";
import { runCustomCommand } from "./run";

export const customCommands: Feature = {
	name: "customCommands",
	// UX proposal: /command is the panel; the other commands are text only
	commands: [panelCommand, ...commands],
	routes: [saveRoute, answerRoute],
	elements: [repliesPanel],
	messageActions: [saveAction, answerAction],
	textFallback: runCustomCommand,
	docsPages: pages,
};
