// Autodelete: rules that delete matching messages a while after they're sent, and the
// autopublish rules stored with them. apply-rules.ts applies them, on the bot's own
// MESSAGE_CREATE listener (src/bot/app.ts).

import { slashGroup, type Feature } from "../../framework";
import { autodeletePanel, autodeleteCommand } from "./panel";
import { autopublishAdd } from "./autopublish";
import { oldCommands } from "./commands";
import { docsPages } from "./docs";
import { autodeleteSetup } from "./storage";

export const autodelete: Feature = {
	name: "autodelete",
	commands: [autodeleteCommand, autopublishAdd, ...oldCommands],
	slashGroups: [
		slashGroup(
			"autopublish",
			"Publish new messages in an announcement channel automatically.",
		),
	],
	elements: [autodeletePanel],
	docsPages,
	setupCounts: [autodeleteSetup],
};
