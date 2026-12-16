// The text commands that added, changed and removed custom commands before /command
// (panel.ts) did it all: typing one says where it moved.

import { inOnePlace, moved, type Command } from "../../framework";

const REPLIES_IN_THE_PANEL = inOnePlace(
	"Saved replies are added and changed",
	{ slash: "command" },
	", then **Add a reply**, or **Edit** on a reply (an empty text deletes it).",
);

const LISTS_IN_THE_PANEL = inOnePlace(
	"Quote lists are added and changed",
	{ slash: "command" },
	", then **Add a quote list**, or **Edit** on a list (an empty link deletes it).",
);

const REMOVED_IN_THE_PANEL = inOnePlace(
	"Custom commands are deleted",
	{ slash: "command" },
	": press **Edit** on one, and empty its text, link or name.",
);

export const removedCommands: Command[] = [
	moved("command add", REPLIES_IN_THE_PANEL),
	moved("lists add", LISTS_IN_THE_PANEL),
	moved("lists edit", LISTS_IN_THE_PANEL),
	moved("command remove", REMOVED_IN_THE_PANEL),
	moved("lists remove", REMOVED_IN_THE_PANEL),
	moved("list remove", REMOVED_IN_THE_PANEL),
];
