// Quickrank: moderators give members roles quickly, by rank name (`rank`, /rank) or by
// reacting with a rank emoji. The `quickrank …` commands set it up.

import { type Feature } from "../../framework";
import { setupCommands } from "./commands";
import { giveAction, giveRoute, undoPanel } from "./give";
import { panelCommand, quickrankPanel } from "./panel";
import { docsPages } from "./docs";
import { rank } from "./rank";
import { onRankReaction } from "./reactions";
import { rankButton, rankPicker } from "./ticket";

export const quickrank: Feature = {
	name: "quickrank",
	// UX proposal: the setup commands are text only; /quickrank is the panel
	commands: [rank, panelCommand, ...setupCommands],
	routes: [rankButton, rankPicker, giveRoute],
	elements: [quickrankPanel, undoPanel],
	messageActions: [giveAction],
	docsPages,
	events: { reactionAdd: onRankReaction },
};
