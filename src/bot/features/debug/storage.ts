// What the debug commands read and write of other features' settings, through their storage.

import { listRules, ruleLimit, setRuleLimit } from "../autodelete/storage";
import { ticketsConfigured } from "../tickets/storage";

export { ticketsConfigured };

/** Sets the guild's autodelete rule limit; returns the limit it had before. */
export async function setAutodeleteLimit(
	guildId: string,
	limit: number,
): Promise<{ old: number }> {
	const old = await ruleLimit(guildId);
	await setRuleLimit(guildId, limit);
	return { old };
}

export async function hasAutodeleteRules(guildId: string): Promise<boolean> {
	return (await listRules(guildId)).length > 0;
}
