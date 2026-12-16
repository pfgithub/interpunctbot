// `command add`, from before /command (panel.ts) added saved replies: typing it says where
// they're added now. `command remove` and `lists edit` say the same about a saved reply
// (commands.ts).

import { inOnePlace, moved, type Command } from "../../framework";

export const REPLIES_IN_THE_PANEL = inOnePlace(
	"Saved replies are added and changed",
	{ slash: "command" },
	", then **Add a reply**, or **Edit** on a reply (an empty text deletes it).",
);

export const removedCommands: Command[] = [
	moved("command add", REPLIES_IN_THE_PANEL),
];
