// The old ticket setup commands, replaced by the /ticket panel (panel.ts): typing one says
// where it went.

import type { Command } from "../../framework";
import { callMarkdown, moved, type MovedTo } from "../channels/removed";
import { panelCommand } from "./panel";

const NOW: MovedTo = async (ctx) =>
	`Tickets are set up in one place now: ${await callMarkdown(ctx, panelCommand)} has every setting, posts the button members press, and opens a test ticket.`;

export const movedCommands: Command[] = [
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

/** `ticket logs`: the old logs were discontinued before the panel; transcripts replace them. */
export const logsNotice: Command = moved(
	"ticket logs",
	async (ctx) =>
		`Ticket logs are discontinued (Discord now expires attachment links). Choose a transcripts channel in ${await callMarkdown(ctx, panelCommand)} instead: it copies every message and attachment sent in a ticket.`,
);
