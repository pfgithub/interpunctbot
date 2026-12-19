// Quickrank: moderators give members roles quickly: by rank name (`rank`, /rank), by
// reacting with a rank emoji (taking the ✅ off takes it back), from the member's message
// or the member (Apps → Give rank) or from a ticket's rank menu. The /quickrank panel sets
// the ranks up.

import { type Feature } from "../../framework";
import { giveAction, givePanel, giveToMember } from "./give";
import { quickrankCommand, quickrankPanel, quickrankArea } from "./panel";
import { docsPages } from "./docs";
import { rankCommand } from "./rank";
import { createRankReactions } from "./reactions";
import { removedCommands } from "./removed";
import { quickrankSetup } from "./storage";
import { rankButton, rankPicker } from "./ticket-ranking";

/** The quickrank feature, with its own reaction rankings in progress for this bot process. */
export function quickrank(): Feature {
	const reactions = createRankReactions();
	return {
		name: "quickrank",
		settingsArea: quickrankArea,
		// the setup commands /quickrank replaces say where they went (text only)
		commands: [rankCommand, quickrankCommand, ...removedCommands],
		routes: [rankButton, rankPicker],
		elements: [quickrankPanel, givePanel],
		messageCommands: [giveAction],
		userCommands: [giveToMember],
		docsPages,
		events: {
			reactionAdd: reactions.add,
			reactionRemove: reactions.remove,
		},
		setupCounts: [quickrankSetup],
	};
}
export { en as stringsEn } from "./strings.en";
