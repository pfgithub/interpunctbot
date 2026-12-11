// Panels and role buttons: the panel editor (newpanel, editpanel, sendpanel: /panel), saved
// panels and the panel commands that send them, grantrolebtn (/button role), and the
// buttons they post.

import type { Feature } from "../../framework";
import { expiredConfirm, grantRole } from "./buttons";
import { commands, slashGroups } from "./commands";
import { buttonsPage } from "./docs";
import { panelEditor } from "./editor";

export const panels: Feature = {
	name: "panels",
	commands,
	slashGroups,
	elements: [panelEditor],
	routes: [grantRole, expiredConfirm],
	docsPages: [buttonsPage],
};
