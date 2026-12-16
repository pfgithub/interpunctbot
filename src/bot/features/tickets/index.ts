// Tickets: a private channel per member who asks, in a category the server picks. The
// /ticket panel sets them up; the Open a ticket button (or a reaction on the invitation
// message) opens one; Close (or 🗑️) closes it, Reopen brings it back until the channel is
// deleted; messages in tickets are copied to the transcripts channel.

import { callOf, raw, type Feature } from "../../framework";
import { autoclose, autocloseWarning } from "./autoclose";
import { removedCommands } from "./removed";
import { ticketDelete } from "./close";
import { claimButton, closeButton } from "./controls";
import { createTicketButton } from "./create";
import { disableConfirmation } from "./disable";
import { docsPages } from "./docs";
import { createTicketMessageHook, onTicketReaction } from "./events";
import { reopenButton } from "./reopen";
import { ticketCommand, ticketPanel, ticketsArea } from "./panel";
import { hasTicketSettings, ticketSetup } from "./storage";

export { ticketOwner } from "./owner";

export const tickets: Feature = {
	name: "tickets",
	settingsArea: ticketsArea,
	// /ticket is the panel; the setup commands it replaces say where they went
	commands: [ticketCommand, ...removedCommands],
	elements: [disableConfirmation, ticketPanel],
	routes: [createTicketButton, closeButton, claimButton, reopenButton],
	timedEvents: [autoclose, autocloseWarning, ticketDelete],
	docsPages,
	events: {
		// transcripts copy the bots' messages too
		message: { ignored: true, run: createTicketMessageHook() },
		reactionAdd: onTicketReaction,
	},
	setupCounts: [ticketSetup],
	async diagnose(ctx) {
		if (!(await hasTicketSettings(ctx.guild.id))) return undefined;
		return raw(
			`### Tickets\n${(await callOf(ctx, ticketCommand)).markdown} says whether tickets work and what's missing.`,
		);
	},
};
export { en as stringsEn } from "./strings.en";
