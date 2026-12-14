// What the debug commands read and write in a guild's settings row (Database's cached row).

import Database from "../../../db/guild-row";

/** Sets the guild's autodelete rule limit; returns the limit it had before. */
export async function setAutodeleteLimit(
	guildId: string,
	limit: number,
): Promise<{ old: number }> {
	const db = new Database(guildId);
	await db.getOrLoadData();
	const old = await db.getAutodeleteLimit();
	await db.setAutodeleteLimit(limit);
	return { old };
}

export async function hasAutodeleteRules(guildId: string): Promise<boolean> {
	return (await new Database(guildId).getAutodelete()).rules.length > 0;
}

export async function ticketsConfigured(guildId: string): Promise<boolean> {
	return await new Database(guildId).ticketConfigured();
}
