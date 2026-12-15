// The ticket setup commands that the /ticket panel (panel.ts) replaces (`ticket category`,
// `ticket welcome`, `createticketbtn` and the rest): typing one says where it went. They
// have no slash forms; /ticket is the panel.

import type { Command } from "../../framework";
import { callMarkdown, moved, type MovedTo } from "../channels/removed";
import { ticketCommand } from "./panel";

const IN_THE_PANEL: MovedTo = async (ctx) =>
	`Tickets are set up in one place now: ${await callMarkdown(ctx, ticketCommand)} has every setting, posts the button members press, and opens a test ticket.`;

export const movedTicketCommands: Command[] = [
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
].map((name) => moved(name, IN_THE_PANEL));
// `ticket logs`: transcripts do what the logs did
movedTicketCommands.push(
	moved(
		"ticket logs",
		async (ctx) =>
			`Ticket logs are discontinued (Discord now expires attachment links). Choose a transcripts channel in ${await callMarkdown(ctx, ticketCommand)} instead: it copies every message and attachment sent in a ticket.`,
	),
);
