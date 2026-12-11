// Autoban's words: one JSON list in the guild's row (`nameScreening2`, which took over from
// the older `nameScreening`), through Database's cached row.

import Database from "../../../Database";

/**
 * The words. `db` is for the member listener, which shares its instance with the welcome
 * message so that a join loads the guild's row once.
 */
export async function autobanWords(
	guildId: string,
	db: Database = new Database(guildId),
): Promise<string[]> {
	return await db.getAutoban();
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
