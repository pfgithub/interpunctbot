// Whether the server logs messages: the `logging` column of its row ("true" / "false").

import GuildRow from "../../../db/guild-row";

export async function loggingEnabled(guildId: string): Promise<boolean> {
	return (await new GuildRow(guildId).load("logging")) === "true";
}

export async function setLoggingEnabled(
	guildId: string,
	enabled: boolean,
): Promise<void> {
	await new GuildRow(guildId).save("logging", String(enabled));
}
