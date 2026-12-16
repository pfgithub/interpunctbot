// What help reads from the database: whether a server is new to inter·punct.

import { GuildRow } from "../../../db/guild-row";

/** A server with no stored settings: inter·punct was never set up there (or its data was deleted). */
export async function isNewServer(guildId: string): Promise<boolean> {
	return !(await GuildRow.exists(guildId));
}
