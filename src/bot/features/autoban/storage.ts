// Autoban's words: one JSON list in the guild's row (`nameScreening2`, which took over from
// the older `nameScreening`), through Database's cached row.

import Database from "../../../db/guild-row";

export async function autobanWords(guildId: string): Promise<string[]> {
	return await new Database(guildId).getAutoban();
}

/** Adds the words (duplicates included), in one locked change; returns the whole list. */
export async function addAutobanWords(
	guildId: string,
	words: string[],
): Promise<string[]> {
	return await new Database(guildId).updateAutoban((all) => {
		all.push(...words);
		return [...all];
	});
}

export async function clearAutobanWords(guildId: string): Promise<void> {
	await new Database(guildId).setAutoban([]);
}
