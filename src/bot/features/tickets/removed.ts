// The ticket setup commands that the /ticket panel (panel.ts) replaces (`ticket category`,
// `ticket welcome`, `createticketbtn` and the rest): typing one says where it went. They
// have no slash forms; /ticket is the panel.

import type { Command } from "../../framework";
import { moved } from "../channels/removed";

const NOW =
	"Tickets are set up in one place now: `/ticket` (or `ticket`) has every setting, posts the button members press, and opens a test ticket.";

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
].map((name) => moved(name, NOW));
// `ticket logs`: transcripts do what the logs did
movedTicketCommands.push(
	moved(
		"ticket logs",
		"Ticket logs are discontinued (Discord now expires attachment links). Choose a transcripts channel in `/ticket` instead: it copies every message and attachment sent in a ticket.",
	),
);
