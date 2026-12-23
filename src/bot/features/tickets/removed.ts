// The ticket setup commands that the /ticket panel (panel.ts) replaces (`ticket category`,
// `ticket welcome`, `createticketbtn` and the rest): typing one says where it went. They
// have no slash forms; /ticket is the panel.

import { inOnePlace, moved, type Command, callOf } from "../../framework";
import { ticketCommand } from "./panel";

const IN_THE_PANEL = inOnePlace(
	(t) => t.tickets.removed.what,
	ticketCommand,
	(t) => t.tickets.removed.after,
);

export const removedCommands: Command[] = [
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
	].map((name) => moved(name, IN_THE_PANEL, "tickets")),
	// `ticket logs`: transcripts do what the logs did
	moved(
		"ticket logs",
		async (ctx) =>
			ctx.t.tickets.removed.logs(await callOf(ctx, ticketCommand)),
		"tickets",
	),
];
