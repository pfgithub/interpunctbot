// Panels and role buttons: /panel builds a message with buttons that give roles or open
// links (builder.ts), Apps → interpunct → Edit buttons changes one, and the buttons they
// post. The old commands, and the old editor's buttons, say where they moved; the role and
// link buttons posted with the old editor still work.

import { inertButton, type Feature } from "../../framework";
import { expiredConfirm, grantRole, roleError, unsupported } from "./buttons";
import { panelBuilder, panelCommand, roleButtonsArea } from "./builder";
import { editButtonsAction } from "./posted-message";
import { pickRoles, rolePicker } from "./role-picker";
import { removedCommands, retiredEditor } from "./removed";
import { docsPages } from "./docs";

export const panels: Feature = {
	name: "panels",
	settingsArea: roleButtonsArea,
	commands: [panelCommand, ...removedCommands],
	elements: [panelBuilder, rolePicker],
	retiredElements: [retiredEditor],
	routes: [
		grantRole,
		pickRoles,
		roleError,
		unsupported,
		expiredConfirm,
		inertButton,
	],
	messageActions: [editButtonsAction],
	docsPages,
};
export { en as stringsEn } from "./strings.en";
