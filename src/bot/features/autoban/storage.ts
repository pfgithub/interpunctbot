// Autoban's words: one JSON list in the guild's row (`nameScreening2`, which took over from
// the older `nameScreening`), through Database's cached row.

import Database from "../../../Database";

/** The words. `db`: an instance the caller already has. */
export async function autobanWords(
	guildId: string,
	db: Database = new Database(guildId),
): Promise<string[]> {
	return await db.getAutoban();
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
