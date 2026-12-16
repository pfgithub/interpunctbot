// The old message-log setting: the `logging` column of the server's row ("true" / "false").

import { GuildRow } from "../../../db/guild-row";

export async function loadLoggingEnabled(guildId: string): Promise<boolean> {
	return (await new GuildRow(guildId).load("logging")) === "true";
}

/** Turns the stored setting off (logging itself is gone; nothing turns it on). */
export async function saveLoggingOff(guildId: string): Promise<void> {
	await new GuildRow(guildId).save("logging", "false");
}
