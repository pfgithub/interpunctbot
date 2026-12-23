// The old `autoban add`, `autoban list` and `autoban clear`, which the panel (panel.ts)
// replaces: typing one says where it went.

import { inOnePlace, moved, type Command } from "../../framework";
import { autobanCommand } from "./panel";

const IN_THE_PANEL = inOnePlace(
	(t) => t.autoban.removed.what,
	autobanCommand,
	(t) => t.autoban.removed.after,
);

export const removedCommands: Command[] = [
	"autoban add",
	"autoban list",
	"autoban clear",
].map((name) => moved(name, IN_THE_PANEL, "autoban"));
