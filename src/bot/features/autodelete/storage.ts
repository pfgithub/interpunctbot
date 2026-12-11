// Autodelete rules: one JSON list in the guild's settings row, the one the text commands
// (src/commands/autodeleteText.ts) and the handler that deletes messages (src/events/autodelete.ts)
// read and write, through Database's cached row.

import Database, {
	type AutodeleteRule,
	type AutodeleteRuleNoID,
} from "../../../Database";

export async function listRules(guildId: string): Promise<AutodeleteRule[]> {
	return (await new Database(guildId).getAutodelete()).rules;
}

/** The new rule's id, or the guild's limit if it has that many rules already. */
export async function addRule(
	guildId: string,
	rule: AutodeleteRuleNoID,
): Promise<{ id: number } | { limit: number }> {
	const db = new Database(guildId);
	const limit = await db.getAutodeleteLimit();
	if ((await db.getAutodelete()).rules.length >= limit) return { limit };
	return { id: await db.addAutodelete(rule) };
}

/** false if there was no such rule */
export async function removeRule(
	guildId: string,
	id: number,
): Promise<boolean> {
	return await new Database(guildId).removeAutodelete(id);
}
