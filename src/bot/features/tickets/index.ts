// Tickets: a private channel per member who asks, in a category the server picks. The
// `ticket …` commands and /ticket set them up; a reaction on the invitation message or the
// CREATETICKET button opens one; 🗑️ closes it; messages in tickets are copied to the
// transcripts channel.

import { type Feature } from "../../framework";
import { autoclose } from "./autoclose";
import { createTicketButtonCommand } from "./button";
import * as settings from "./commands";
import { ticketDelete } from "./close";
import { claimButton, closeButton } from "./controls";
import { createTicketButton } from "./create";
import { disableCommand, disableElements } from "./disable";
import { docsPages } from "./docs";
import { onTicketMessage, onTicketReaction } from "./hooks";
import { invitationCommand } from "./invitation";
import { panelCommand, ticketPanel } from "./panel";

export { ticketOwner } from "./owner";

export const tickets: Feature = {
	name: "tickets",
	// UX proposal: the settings commands are text only; /ticket is the panel
	commands: [
		panelCommand,
		settings.category,
		invitationCommand,
		settings.welcome,
		settings.transcripts,
		settings.ping,
		settings.autoclose,
		settings.deletetime,
		settings.diagnose,
		settings.creatorCanClose,
		settings.dmOnClose,
		disableCommand,
		settings.logs,
		settings.info,
		createTicketButtonCommand,
	],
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
