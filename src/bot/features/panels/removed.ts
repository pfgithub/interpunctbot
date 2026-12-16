// The panel commands moved to /panel (builder.ts): newpanel, editpanel, sendpanel and
// grantrolebtn answer with where, and the old prompt answers (givetext, giverole,
// giveemoji) say the same. So do the buttons of the old editor's messages (element PANL),
// still in channels where someone posted one.

import {
	callOf,
	inOnePlace,
	moved,
	type Command,
	type MovedTo,
} from "../../framework";
import { panelCommand } from "./builder";

const NOW = inOnePlace(
	(t) => t.panels.removed.what,
	panelCommand,
	(t) => t.panels.removed.after,
);

export const removedCommands: Command[] = [
	"newpanel",
	"editpanel",
	"sendpanel",
	"grantrolebtn",
	"givetext",
	"giverole",
	"giveemoji",
].map((name) => moved(name, NOW));

/** The old editor's messages: their buttons say where it moved. */
export const retiredEditor: { kind: string; now: MovedTo } = {
	kind: "PANL",
	now: async (ctx) =>
		ctx.t.panels.removed.editor(await callOf(ctx, panelCommand)),
};
