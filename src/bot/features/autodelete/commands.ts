// The old autodelete text commands: `autodelete list` opens the panel (panel.ts), as
// `autodelete` does; `add` and `remove` say where rules are set up; `restrict` and `bypass`,
// never finished, say what to use instead. None has a slash form.

import { command, type Command } from "../../framework";
import { openPanel, panelCommand } from "./panel";
import {
	callMarkdown,
	moved,
	removed,
	type MovedTo,
} from "../channels/removed";

const IN_THE_PANEL: MovedTo = async (ctx) =>
	`Autodelete rules are set up in one place now: ${await callMarkdown(ctx, panelCommand)}, then **Add a rule**, or **Edit** on a rule to change or remove it.`;

const listAlias = command({
	name: "autodelete list",
	slash: false,
	docs: {
		usage: "autodelete list",
		description:
			"Opens the autodelete panel, as {Command|autodelete} does.",
		examples: [],
		noExamples: "The panel is interactive: see the guide above.",
		hidden: true,
	},
	args: {},
	requires: { guild: true, runner: ["manage_server", "manage_messages"] },
	run: openPanel,
});

export const oldCommands: Command[] = [
	listAlias,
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
