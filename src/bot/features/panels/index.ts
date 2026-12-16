// Panels and role buttons: /panel builds a message with buttons that give roles or open
// links (builder.ts), Apps → interpunct → Edit buttons changes one, and the buttons they
// post. The old commands say where they moved; buttons posted by the old editor still work.

import { inertButton, type Feature } from "../../framework";
import { expiredConfirm, grantRole, roleError, unsupported } from "./buttons";
import { panelBuilder, panelCommand, roleButtonsArea } from "./builder";
import { editButtonsAction } from "./posted-message";
import { removedCommands } from "./removed";
import { buttonsPage } from "./docs";

export const panels: Feature = {
	name: "panels",
	settingsArea: roleButtonsArea,
	commands: [panelCommand, ...removedCommands],
	elements: [panelBuilder],
	routes: [grantRole, roleError, unsupported, expiredConfirm, inertButton],
	messageActions: [editButtonsAction],
	docsPages: [buttonsPage],
};
