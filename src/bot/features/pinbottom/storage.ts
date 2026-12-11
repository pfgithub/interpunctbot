// pinbottom's settings: per channel in the guild's `channeloptions` JSON (its text, what it
// may ping, the copy last posted), through Database's cached row.

import Database from "../../../Database";
import type { AllowedMentions } from "../../../lib/mentions";
import { ownGet } from "../../../lib/safekeys";

export type Pinbottom = {
	pinBottom?: string;
	/** what `pinBottom` may ping, decided when it was set; unset for older configs */
	pinBottomMentions?: AllowedMentions;
	/** the copy last posted (the misspelling is the stored JSON key) */
	lastestPinBottom?: string;
};

export async function pinbottomOf(
	guildId: string,
	channelId: string,
): Promise<Pinbottom | undefined> {
	return ownGet(await new Database(guildId).getChannelOptions(), channelId);
}

/**
 * Changes the channel's settings. A read, then a write of every channel's: a change at
 * the same moment (a copy posted while the command sets it) can lose one.
 */
export async function updatePinbottom(
	guildId: string,
	channelId: string,
	change: (p: Pinbottom) => void,
): Promise<void> {
	const db = new Database(guildId);
	const all = await db.getChannelOptions();
	const p = ownGet(all, channelId) ?? {};
	change(p);
	all[channelId] = p;
	await db.setChannelOptions(all);
}
