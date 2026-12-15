// The ticket setup commands that the /ticket panel (panel.ts) replaces (`ticket category`,
// `ticket welcome`, `createticketbtn` and the rest): typing one says where it went. They
// have no slash forms; /ticket is the panel.

import {
	moved,
	type Command,
	type MovedTo,
	callOf,
	markup,
} from "../../framework";
import { ticketCommand } from "./panel";

const IN_THE_PANEL: MovedTo = async (ctx) =>
	markup`Tickets are set up in one place now: ${await callOf(ctx, ticketCommand)} has every setting, posts the button members press, and opens a test ticket.`;

export const movedTicketCommands: Command[] = [
	...[
		"ticket category",
		"ticket invitation",
		"ticket welcome",
		"ticket transcripts",
		"ticket ping",
		"ticket autoclose",
		"ticket deletetime",
		"ticket creatorcanclose",
		"ticket dmonclose",
		"ticket disable",
		"ticket diagnose",
		"ticket info",
		"createticketbtn",
	].map((name) => moved(name, IN_THE_PANEL)),
	// `ticket logs`: transcripts do what the logs did
	moved(
		"ticket logs",
		async (ctx) =>
			markup`Ticket logs are discontinued (Discord now expires attachment links). Choose a transcripts channel in ${await callOf(ctx, ticketCommand)} instead: it copies every message and attachment sent in a ticket.`,
	),
];
