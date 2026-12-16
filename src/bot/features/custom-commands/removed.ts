// The text commands that added, changed and removed custom commands before /command
// (panel.ts) did it all: typing one says where it moved.

import { inOnePlace, moved, type Command } from "../../framework";

const REPLIES_IN_THE_PANEL = inOnePlace(
	(t) => t.customCommands.removed.repliesWhat,
	{ slash: "command" },
	(t) => t.customCommands.removed.repliesAfter,
);

const LISTS_IN_THE_PANEL = inOnePlace(
	(t) => t.customCommands.removed.listsWhat,
	{ slash: "command" },
	(t) => t.customCommands.removed.listsAfter,
);

const REMOVED_IN_THE_PANEL = inOnePlace(
	(t) => t.customCommands.removed.removedWhat,
	{ slash: "command" },
	(t) => t.customCommands.removed.removedAfter,
);

export const removedCommands: Command[] = [
	moved("command add", REPLIES_IN_THE_PANEL),
	moved("lists add", LISTS_IN_THE_PANEL),
	moved("lists edit", LISTS_IN_THE_PANEL),
	moved("command remove", REMOVED_IN_THE_PANEL),
	moved("lists remove", REMOVED_IN_THE_PANEL),
	moved("list remove", REMOVED_IN_THE_PANEL),
];
