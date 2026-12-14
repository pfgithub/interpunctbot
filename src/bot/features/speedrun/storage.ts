// The server's speedrun.com game and default category, in its settings row.

import Database from "../../../db/guild-row";

export async function getDefault(
	guildId: string,
): Promise<{ gameID: string; categoryID: string } | undefined> {
	return await new Database(guildId).getSpeedrunDefault();
}

export async function setDefault(
	guildId: string,
	gameId: string,
	categoryId: string,
): Promise<void> {
	await new Database(guildId).setSpeedrunDefault(gameId, categoryId);
}

export async function clearDefault(guildId: string): Promise<void> {
	await new Database(guildId).disableSpeedrun();
}
