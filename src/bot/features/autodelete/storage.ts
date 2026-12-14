// Autodelete rules: one JSON list in the guild's settings row, the one the handler that
// deletes messages (handler.ts) reads too, through Database's cached row.

import Database, {
	type AutodeleteRule,
	type AutodeleteRuleNoID,
} from "../../../db/guild-row";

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

/** Adds as many of `rules` as the limit allows: how many were added, and the limit. */
export async function addRules(
	guildId: string,
	rules: AutodeleteRuleNoID[],
): Promise<{ added: number; limit: number }> {
	const db = new Database(guildId);
	const limit = await db.getAutodeleteLimit();
	return await db.updateAutodelete((field) => {
		let added = 0;
		for (const rule of rules) {
			if (field.rules.length >= limit) break;
			field.rules.push({ ...rule, id: field.nextID++ });
			added++;
		}
		return { added, limit };
	});
}

/** Replaces a rule (same id); false if there is no such rule. */
export async function replaceRule(
	guildId: string,
	rule: AutodeleteRule,
): Promise<boolean> {
	return await new Database(guildId).updateAutodelete((field) => {
		const i = field.rules.findIndex((r) => r.id === rule.id);
		if (i < 0) return false;
		field.rules[i] = rule;
		return true;
	});
}

/** Turns a rule off (it's kept, and deletes nothing) or on again; false if there is no such rule. */
export async function setRuleDisabled(
	guildId: string,
	id: number,
	disabled: boolean,
): Promise<boolean> {
	return await new Database(guildId).updateAutodelete((field) => {
		const rule = field.rules.find((r) => r.id === id);
		if (!rule) return false;
		if (disabled) rule.disabled = true;
		else delete rule.disabled;
		return true;
	});
}
