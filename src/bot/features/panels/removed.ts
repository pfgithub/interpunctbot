// The panel commands moved to /rolebuttons (builder.ts): its old name panel (text and
// slash), newpanel, editpanel, sendpanel and grantrolebtn answer with where, and the old
// prompt answers (givetext, giverole, giveemoji) say the same. So do the buttons of the old editor's messages (element PANL),
// still in channels where someone posted one.

import {
	callOf,
	inOnePlace,
	moved,
	movedSlash,
	type Command,
	type MovedSlash,
	type MovedTo,
} from "../../framework";
import { roleButtonsCommand } from "./builder";

const NOW = inOnePlace(
	(t) => t.panels.removed.what,
	roleButtonsCommand,
	(t) => t.panels.removed.after,
);

/** `ip!panel` and /panel: the builder's old name. */
const RENAMED: MovedTo = async (ctx) =>
	ctx.t.panels.removed.renamed(await callOf(ctx, roleButtonsCommand));

export const removedCommands: Command[] = [
	moved("panel", RENAMED, "rolebuttons"),
	...[
		"newpanel",
		"editpanel",
		"sendpanel",
		"grantrolebtn",
		"givetext",
		"giverole",
		"giveemoji",
	].map((name) => moved(name, NOW, "rolebuttons")),
];

export const movedSlashCommands: MovedSlash[] = [
	movedSlash("panel", RENAMED, "rolebuttons"),
];

/** The old editor's messages: their buttons say where it moved. */
export const retiredEditor: { kind: string; now: MovedTo } = {
	kind: "PANL",
	now: async (ctx) =>
		ctx.t.panels.removed.editor(await callOf(ctx, roleButtonsCommand)),
};
