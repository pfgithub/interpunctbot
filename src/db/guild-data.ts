// Deleting everything stored for a server (the privacy policy): src/jobs/guild-deletion.ts
// calls it once the bot was removed from the server.
import type { Knex } from "knex";
import { db } from "./connection";
import { tableList } from "./tables";
import { GuildRow } from "./guild-row";

/**
 * The bot was removed from the guild: delete everything stored for it, every table's rows
 * for the server (see the privacy policy). `onlyIf` runs first in the same transaction; if
 * it returns false nothing is deleted and this returns false.
 */
export async function deleteGuildData(
	guildId: string,
	onlyIf?: (trx: Knex.Transaction) => Promise<boolean>,
): Promise<boolean> {
	GuildRow.forget(guildId);
	const deleted = await db().transaction(async (trx) => {
		if (onlyIf && !(await onlyIf(trx))) return false;
		for (const { name, serverColumn } of tableList())
			if (serverColumn)
				await trx(name)
					.where({ [serverColumn]: guildId })
					.del();
		return true;
	});
	// a load that ran during the transaction may have cached the old row
	GuildRow.forget(guildId);
	return deleted;
}
