// Tickets: opening one (the CREATETICKET button, and createTicket for the invitation
// reaction) and its autoclose. The `ticket …` commands, closing, transcripts and the
// reactions are still src/commands/ticket.ts (G5).

import type { Feature } from "../../framework";
import { autoclose } from "./autoclose";
import { createTicketButton } from "./create";

export { createTicket } from "./create";
export { ticketMessage } from "./messages";

export const tickets: Feature = {
	name: "tickets",
	routes: [createTicketButton],
	timedEvents: [autoclose],
};
