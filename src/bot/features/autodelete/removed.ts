// Notices for the autodelete commands that were never finished: typing one says why it's
// gone and what to use instead.

import { removed } from "../channels/removed";

export const removedCommands = [
	removed(
		"autodelete restrict",
		"It was never finished. To delete the messages of members with a role, add a role rule in the `autodelete` panel.",
	),
	removed(
		"autodelete bypass",
		"It was never finished. Members with Manage Messages in a channel can keep a message by putting `{{DoNotDelete}}` in it.",
	),
];
