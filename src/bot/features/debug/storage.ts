// What the debug commands read and write of other features' settings, through their storage.

import { loadRuleLimit, saveRuleLimit } from "../autodelete/storage";

/** Sets the guild's autodelete rule limit; returns the limit it had before. */
export async function saveAutodeleteLimit(
	guildId: string,
	limit: number,
): Promise<{ old: number }> {
	const old = await loadRuleLimit(guildId);
	await saveRuleLimit(guildId, limit);
	return { old };
}
