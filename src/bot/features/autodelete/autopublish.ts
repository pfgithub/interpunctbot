// /autopublish: the autodelete panel's publishing page (panel.ts), private: a menu of the
// announcement channels whose new messages are published to the servers that follow them.
// The rules are stored with the autodelete rules.

import { command, type Command } from "../../framework";
import { autodeletePanel } from "./panel";
import { loadRules } from "./storage";

export const autopublishCommand: Command = command({
	name: "autopublish",
	text: false,
	docs: {
		path: "/help/autodelete/autopublish",
		description: (t) => t.autodelete.autopublish.description,
		extendedDescription: (t) =>
			t.autodelete.autopublish.extendedDescription,
		examples: [],
		noExamples: "The page is interactive: see the description above.",
	},
	args: {},
	requires: { guild: true, runner: ["manage_server", "manage_messages"] },
	async run(ctx) {
		return autodeletePanel.create(
			ctx,
			{ rules: await loadRules(ctx.guild.id), page: 0, publish: true },
			{ visibility: "private" },
		);
	},
});
