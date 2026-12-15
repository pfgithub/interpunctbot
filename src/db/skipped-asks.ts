// The questions a member turned off with "Don't ask again" (plans/ux-style.md rule 10), per
// server and kind of ask: a forever setting, deleted with the server's data.

import { db } from "./connection";
import GuildRow from "./guild-row";

/** Every kind of ask a member can turn off; the stored `ask` values. */
const ASKS = ["purge", "ticket-disable"] as const;
export type Ask = (typeof ASKS)[number];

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

/** `userId` turned off the `ask` question in this server; again is nothing new. */
export async function skipAsk(
	guildId: string,
	userId: string,
	ask: Ask,
	now: number,
): Promise<void> {
	// the startup check for servers the bot left while it was down finds a server's data
	// by its settings row (db/tables.ts reconcile): make sure there is one
	await new GuildRow(guildId).loadRow();
	await db()("skipped_asks")
		.insert({ guild_id: guildId, user_id: userId, ask, created_at: now })
		.onConflict(["guild_id", "user_id", "ask"])
		.ignore();
}
