// The ticket settings: one JSON value in the guild's settings row (the `ticket` column),
// written by the `ticket …` commands (src/commands/ticket.ts) and read through Database's
// cached row.

import Database, { type TicketConfig } from "../../../Database";

export type { TicketConfig };

export async function ticketConfig(guildId: string): Promise<TicketConfig> {
	return await new Database(guildId).getTicket();
}
