// The old autodelete text commands that say where they went: `add` and `remove` say where
// rules are set up; `restrict` and `bypass`, never finished, say what to use instead. None
// has a slash form. (`autodelete list` still opens the panel: panel.ts.)

import {
	callOf,
	inOnePlace,
	moved,
	retired,
	type Command,
} from "../../framework";
import { autodeleteCommand } from "./panel";

const IN_THE_PANEL = inOnePlace(
	(t) => t.autodelete.removed.what,
	autodeleteCommand,
	(t) => t.autodelete.removed.after,
);

export const removedCommands: Command[] = [
	...["autodelete add", "autodelete remove"].map((name) =>
		moved(name, IN_THE_PANEL),
	),
	retired("autodelete restrict", async (ctx) =>
		ctx.t.autodelete.removed.restrict(await callOf(ctx, autodeleteCommand)),
	),
	retired(
		"autodelete bypass",
		async (ctx) => ctx.t.autodelete.removed.bypass,
	),
];
