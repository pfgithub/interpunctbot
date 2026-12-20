// Random word's trophies: the `random_word_trophies` table, one row per member per server
// (the bot's own words nobody typed in time are counted under its id), kept until the
// server's data is deleted.

import { db } from "../../../../db/connection";
import { GuildRow } from "../../../../db/guild-row";

const table = () => db()("random_word_trophies");

/** `userId`'s trophies in the server. */
export async function trophiesOf(
	guildId: string,
	userId: string,
): Promise<number> {
	const row: { trophies: number | string } | undefined = await table()
		.where({ guild_id: guildId, user_id: userId })
		.first("trophies");
	return row ? Number(row.trophies) : 0;
}

/** `count` more trophies for `userId` in the server; their count now. */
export async function addTrophies(
	guildId: string,
	userId: string,
	count: number,
): Promise<number> {
	// the startup check for servers the bot left while it was down finds a server's data by
	// its settings row (src/db/tables.ts reconcile): loading it creates one
	await new GuildRow(guildId).loadRow();
	await table()
		.insert({ guild_id: guildId, user_id: userId, trophies: count })
		.onConflict(["guild_id", "user_id"])
		.merge({
			trophies: db().raw("?? + ??", [
				"random_word_trophies.trophies",
				"excluded.trophies",
			]),
		});
	return await trophiesOf(guildId, userId);
}

/** Takes `count` of `userId`'s trophies if they have that many; whether it did. */
export async function spendTrophies(
	guildId: string,
	userId: string,
	count: number,
): Promise<boolean> {
	const taken = await table()
		.where({ guild_id: guildId, user_id: userId })
		.andWhere("trophies", ">=", count)
		.decrement("trophies", count);
	return taken === 1;
}
