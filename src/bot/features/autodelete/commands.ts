// The old autodelete commands (`autodelete add …`, one `/autodelete add` subcommand per kind
// of rule, `autodelete remove <number>`), replaced by the panel (panel.ts): typing one in
// text says so; their slash forms are gone. `autodelete list` opens the panel.

import { command, type Command } from "../../framework";
import { autodeletePanel, panelCommand } from "./panel";
import { callMarkdown, moved, type MovedTo } from "../channels/removed";
import { listRules } from "./storage";

const NOW: MovedTo = async (ctx) =>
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
	async run(ctx) {
		return autodeletePanel.create(
			ctx,
			{ rules: await listRules(ctx.guild.id), page: 0 },
			{ visibility: "private" },
		);
	},
});

export const commands: Command[] = [
	panelCommand,
	listAlias,
	...["autodelete add", "autodelete remove"].map((name) => moved(name, NOW)),
];
