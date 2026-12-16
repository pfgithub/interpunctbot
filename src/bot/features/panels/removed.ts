// The panel commands moved to /panel (builder.ts): newpanel, editpanel, sendpanel and
// grantrolebtn answer with where, and the old prompt answers (givetext, giverole,
// giveemoji) say the same. So do the buttons of the old editor's messages (element PANL),
// still in channels where someone posted one.

import {
	callOf,
	inOnePlace,
	markup,
	moved,
	raw,
	type Command,
	type MovedTo,
} from "../../framework";
import { panelCommand } from "./builder";

const NOW = inOnePlace(
	"Messages with buttons are made",
	panelCommand,
	", then **Add role buttons** and **Post**. To change one you posted, right-click it → **Apps** → **interpunct** → **Edit buttons**.",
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
		markup`The panel editor is ${await callOf(ctx, panelCommand)} now. Its menu opens the panels you saved, and ${raw("**Post** posts one. To change a message you posted, right-click it → **Apps** → **interpunct** → **Edit buttons**.")}`,
};
