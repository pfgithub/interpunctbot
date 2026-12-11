// Autodelete rules: one JSON list in the guild's settings row, the one the handler that
// deletes messages (src/events/autodelete.ts) reads too, through Database's cached row.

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
	// checked in the same transaction as the write, so two adds at once can't pass the limit
	return await db.updateAutodelete((field) => {
		if (field.rules.length >= limit) return { limit };
		const id = field.nextID++;
		field.rules.push({ ...rule, id });
		return { id };
	});
}

/** false if there was no such rule */
export async function removeRule(
	guildId: string,
	id: number,
): Promise<boolean> {
	return await new Database(guildId).removeAutodelete(id);
}
