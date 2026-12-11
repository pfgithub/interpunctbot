// Autoban's words: one JSON list in the guild's row (`nameScreening2`, which took over from
// the older `nameScreening`), through Database's cached row.

import Database from "../../../Database";

export async function autobanWords(guildId: string): Promise<string[]> {
	return await new Database(guildId).getAutoban();
}

/**
 * Adds the words (duplicates included) and returns the whole list. A read, then a write
 * of the whole list: two adds at the same moment can lose one of them.
 */
export async function addAutobanWords(
	guildId: string,
	words: string[],
): Promise<string[]> {
	const db = new Database(guildId);
	const all = [...(await db.getAutoban()), ...words];
	await db.setAutoban(all);
	return all;
}

export async function clearAutobanWords(guildId: string): Promise<void> {
	await new Database(guildId).setAutoban([]);
}
