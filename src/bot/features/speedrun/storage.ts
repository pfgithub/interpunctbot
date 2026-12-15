// The server's speedrun.com game and default category: the `speedrun_game` and
// `speedrun_category` columns of its row.

import GuildRow from "../../../db/guild-row";

export async function getDefault(
	guildId: string,
): Promise<{ gameID: string; categoryID: string } | undefined> {
	const row = new GuildRow(guildId);
	const gameID = await row.load("speedrun_game");
	const categoryID = await row.load("speedrun_category");
	if (!gameID || !categoryID) return undefined;
	return { gameID, categoryID };
}

export async function setDefault(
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
