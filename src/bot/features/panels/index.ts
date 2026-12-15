// Panels and role buttons: /panel builds a message with buttons that give roles or open
// links (builder.ts), Apps → interpunct → Edit buttons changes one, and the buttons they
// post. The old commands say where they moved; buttons posted by the old editor still work.

import type { Feature } from "../../framework";
import {
	expiredConfirm,
	grantRole,
	inertButton,
	roleError,
	unsupported,
} from "./buttons";
import { panelBuilder, panelCommand } from "./builder";
import { editButtonsAction } from "./posted-message";
import { commands } from "./commands";
import { buttonsPage } from "./docs";

export const panels: Feature = {
	name: "panels",
	commands: [panelCommand, ...commands],
	elements: [panelBuilder],
	routes: [grantRole, roleError, unsupported, expiredConfirm, inertButton],
	messageActions: [editButtonsAction],
	docsPages: [buttonsPage],
};
