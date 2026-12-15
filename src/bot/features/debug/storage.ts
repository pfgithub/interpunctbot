// What the debug commands read and write of other features' settings, through their storage.

import { loadRules, loadRuleLimit, saveRuleLimit } from "../autodelete/storage";
import { hasTicketSettings } from "../tickets/storage";

export { hasTicketSettings };

/** Sets the guild's autodelete rule limit; returns the limit it had before. */
export async function saveAutodeleteLimit(
	guildId: string,
	limit: number,
): Promise<{ old: number }> {
	const old = await loadRuleLimit(guildId);
	await saveRuleLimit(guildId, limit);
	return { old };
}

export async function hasAutodeleteRules(guildId: string): Promise<boolean> {
	return (await loadRules(guildId)).length > 0;
}
