// Tickets: a private channel per member who asks, in a category the server picks. The
// /ticket panel sets them up; a reaction on the invitation message or the
// CREATETICKET button opens one; 🗑️ closes it; messages in tickets are copied to the
// transcripts channel.

import { type Feature } from "../../framework";
import { autoclose } from "./autoclose";
import { logsNotice, movedCommands } from "./commands";
import { ticketDelete } from "./close";
import { claimButton, closeButton } from "./controls";
import { createTicketButton } from "./create";
import { disableElements } from "./disable";
import { docsPages } from "./docs";
import { onTicketMessage, onTicketReaction } from "./hooks";
import { panelCommand, ticketPanel } from "./panel";

export { ticketOwner } from "./owner";

export const tickets: Feature = {
	name: "tickets",
	// /ticket is the panel; the old setup commands say where they went
	commands: [panelCommand, ...movedCommands, logsNotice],
	elements: [...disableElements, ticketPanel],
	routes: [createTicketButton, closeButton, claimButton],
	timedEvents: [autoclose, ticketDelete],
	docsPages,
	events: {
		// transcripts copy the bots' messages too
		message: { ignored: true, run: onTicketMessage },
		reactionAdd: onTicketReaction,
	},
};
