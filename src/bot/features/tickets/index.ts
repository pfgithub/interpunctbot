// Tickets: a private channel per member who asks, in a category the server picks. The
// /ticket panel sets them up; a reaction on the invitation message or the
// CREATETICKET button opens one; Close (or 🗑️) closes it, Reopen brings it back until
// the channel is deleted; messages in tickets are copied to the
// transcripts channel.

import { type Feature } from "../../framework";
import { autoclose, autocloseWarning } from "./autoclose";
import { logsNotice, movedCommands } from "./removed";
import { ticketDelete } from "./close";
import { claimButton, closeButton } from "./controls";
import { createTicketButton } from "./create";
import { disableElements } from "./disable";
import { docsPages } from "./docs";
import { onTicketMessage, onTicketReaction } from "./events";
import { reopenButton } from "./reopen";
import { panelCommand, ticketPanel } from "./panel";

export { ticketOwner } from "./owner";

export const tickets: Feature = {
	name: "tickets",
	// /ticket is the panel; the old setup commands say where they went
	commands: [panelCommand, ...movedCommands, logsNotice],
	elements: [...disableElements, ticketPanel],
	routes: [createTicketButton, closeButton, claimButton, reopenButton],
	timedEvents: [autoclose, autocloseWarning, ticketDelete],
	docsPages,
	events: {
		// transcripts copy the bots' messages too
		message: { ignored: true, run: onTicketMessage },
		reactionAdd: onTicketReaction,
	},
};
