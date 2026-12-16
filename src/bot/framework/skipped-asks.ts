// The questions a member turned off with "Don't ask again" (plans/ux-style.md rule 10), per
// server and kind of ask: a forever setting, deleted with the server's data.

import { db } from "../../db/connection";

/** Every kind of ask a member can turn off: the stored `ask` values (at most 40 characters). */
export type Ask = "purge" | "ticket-disable";

/** Whether `userId` turned off the `ask` question in this server. */
export async function isAskSkipped(
	guildId: string,
	userId: string,
	ask: Ask,
): Promise<boolean> {
	const row: unknown = await db()("skipped_asks")
		.where({ guild_id: guildId, user_id: userId, ask })
		.first("ask");
	return row !== undefined;
}

/**
 * `userId` turned off the `ask` question in this server; again is nothing new. The server
 * must have a settings row (guild-settings.ts saveAskSkipped makes sure).
 */
export async function skipAsk(
	guildId: string,
	userId: string,
	ask: Ask,
	now: number,
): Promise<void> {
	await db()("skipped_asks")
		.insert({ guild_id: guildId, user_id: userId, ask, created_at: now })
		.onConflict(["guild_id", "user_id", "ask"])
		.ignore();
}
