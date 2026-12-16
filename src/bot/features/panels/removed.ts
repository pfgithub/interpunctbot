// The panel commands moved to /panel (builder.ts): newpanel, editpanel, sendpanel and
// grantrolebtn answer with where, and the old prompt answers (givetext, giverole,
// giveemoji) say the same.

import { inOnePlace, moved, type Command } from "../../framework";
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
