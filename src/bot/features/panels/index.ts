// Panels and role buttons: /panel builds a message with buttons that give roles or open
// links (builder.ts), Apps → interpunct → Edit buttons changes one, and the buttons they
// post. The old commands say where they moved; editor messages posted before still work.

import type { Feature } from "../../framework";
import { expiredConfirm, grantRole, roleError, unsupported } from "./buttons";
import { editButtonsAction, panelBuilder, panelCommand } from "./builder";
import { commands } from "./commands";
import { buttonsPage } from "./docs";
import { panelEditor } from "./editor";

export const panels: Feature = {
	name: "panels",
	commands: [panelCommand, ...commands],
	elements: [panelEditor, panelBuilder],
	routes: [grantRole, roleError, unsupported, expiredConfirm],
	messageActions: [editButtonsAction],
	docsPages: [buttonsPage],
};
