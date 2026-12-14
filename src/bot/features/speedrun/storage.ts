// The server's speedrun.com game and default category: the `speedrun` column of its row,
// "gameID, categoryID".

import GuildRow from "../../../db/guild-row";

export async function getDefault(
	guildId: string,
): Promise<{ gameID: string; categoryID: string } | undefined> {
	const [gameID, categoryID] = (
		(await new GuildRow(guildId).get("speedrun")) || ""
	).split(", ");
	// unset or malformed: no ", " to split on
	if (gameID === undefined || !categoryID) return undefined;
	return { gameID, categoryID };
}

export async function setDefault(
	guildId: string,
	gameId: string,
	categoryId: string,
): Promise<void> {
	await new GuildRow(guildId).set("speedrun", `${gameId}, ${categoryId}`);
}

export async function clearDefault(guildId: string): Promise<void> {
	await new GuildRow(guildId).set("speedrun", undefined);
}
