// The old autodelete text commands that say where they went: `add` and `remove` say where
// rules are set up; `restrict` and `bypass`, never finished, say what to use instead. None
// has a slash form. (`autodelete list` still opens the panel: panel.ts.)

import { inOnePlace, moved, removed, type Command } from "../../framework";
import { autodeleteCommand } from "./panel";

const IN_THE_PANEL = inOnePlace(
	"Autodelete rules are set up",
	autodeleteCommand,
	", then **Add a rule**, or **Edit** on a rule to change or remove it.",
);

export const removedCommands: Command[] = [
	...["autodelete add", "autodelete remove"].map((name) =>
		moved(name, IN_THE_PANEL),
	),
	removed(
		"autodelete restrict",
		"It was never finished. To delete the messages of members with a role, add a role rule in the `autodelete` panel.",
	),
	removed(
		"autodelete bypass",
		"It was never finished. Members with Manage Messages in a channel can keep a message by putting `{{DoNotDelete}}` in it.",
	),
];
