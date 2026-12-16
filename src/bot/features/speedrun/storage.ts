// The server's speedrun.com game and default category: the `speedrun_game` and
// `speedrun_category` columns of its row.

import { GuildRow } from "../../../db/guild-row";

export async function loadDefault(
	guildId: string,
): Promise<{ gameId: string; categoryId: string } | undefined> {
	const row = new GuildRow(guildId);
	const gameId = await row.load("speedrun_game");
	const categoryId = await row.load("speedrun_category");
	if (!gameId || !categoryId) return undefined;
	return { gameId, categoryId };
}

export async function saveDefault(
	guildId: string,
	gameId: string,
	categoryId: string,
): Promise<void> {
	await new GuildRow(guildId).saveColumns({
		speedrun_game: gameId,
		speedrun_category: categoryId,
	});
}

export async function clearDefault(guildId: string): Promise<void> {
	await new GuildRow(guildId).saveColumns({
		speedrun_game: undefined,
		speedrun_category: undefined,
	});
}
