// The ticket settings: one JSON value in the guild's settings row (the `ticket` column),
// read and written through Database's cached row.

import Database, { type TicketConfig } from "../../../db/guild-row";

export type { TicketConfig };

export async function ticketConfig(guildId: string): Promise<TicketConfig> {
	return await new Database(guildId).getTicket();
}

/** undefined removes every ticket setting (`ticket disable`). */
export async function setTicketConfig(
	guildId: string,
	config: TicketConfig | undefined,
): Promise<void> {
	await new Database(guildId).setTicket(config);
}

/**
 * Changes the main settings, keeping the rest, in one locked change (Database.updateJson);
 * returns every setting after it.
 */
export async function updateTicketConfig(
	guildId: string,
	change: (main: TicketConfig["main"]) => void,
): Promise<TicketConfig> {
	return await new Database(guildId).updateTicket((config) => {
		change(config.main);
		return config;
	});
}
