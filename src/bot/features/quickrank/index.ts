// Quickrank: moderators give members roles quickly, by rank name (`rank`, /rank) or by
// reacting with a rank emoji. The `quickrank …` commands set it up.

import { slashGroup, type Feature } from "../../framework";
import { setupCommands } from "./commands";
import { docsPages } from "./docs";
import { rank } from "./rank";
import { onRankReaction } from "./reactions";
import { rankButton, rankPicker } from "./ticket";

export const quickrank: Feature = {
	name: "quickrank",
	commands: [rank, ...setupCommands],
	slashGroups: [
		slashGroup(
			"quickrank",
			"Set up rank names, emojis and chains for the rank command.",
		),
		slashGroup(
			"quickrank add",
			"Give a role a rank name, an emoji or another role to give with it.",
		),
		slashGroup("quickrank set", "Set who can rank without Manage Roles."),
	],
	routes: [rankButton, rankPicker],
	docsPages,
	events: { reactionAdd: onRankReaction },
};
