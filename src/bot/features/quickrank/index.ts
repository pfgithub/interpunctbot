// Quickrank: moderators give members roles quickly, by rank name (`rank`, /rank) or by
// reacting with a rank emoji. The `quickrank …` commands set it up.

import { type Feature } from "../../framework";
import { setupCommands } from "./removed";
import { giveAction, givePanel } from "./give";
import { panelCommand, quickrankPanel } from "./panel";
import { docsPages } from "./docs";
import { rank } from "./rank";
import { onRankReaction } from "./reactions";
import { rankButton, rankPicker } from "./ticket-ranking";

export const quickrank: Feature = {
	name: "quickrank",
	// UX proposal: the setup commands are text only; /quickrank is the panel
	commands: [rank, panelCommand, ...setupCommands],
	routes: [rankButton, rankPicker],
	elements: [quickrankPanel, givePanel],
	messageActions: [giveAction],
	docsPages,
	events: { reactionAdd: onRankReaction },
};
