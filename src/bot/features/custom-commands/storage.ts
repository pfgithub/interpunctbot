// A server's custom commands, quote lists and panel commands, by lowercase name: the
// guild row's `searchablePastebins` JSON, read through Database's row (Database.ts), which
// also lists the old `quotes` column as the list `quote` and old bare pastebin ids as
// lists. Writing stores every entry in today's shape.

import Database, {
	type CustomCommandsField,
	type NotPromise,
} from "../../../db/guild-row";

export type CustomCommands = CustomCommandsField;
export type CustomCommand = CustomCommands[string];

/** null-prototype: names are user text */
export async function customCommands(guildId: string): Promise<CustomCommands> {
	return await new Database(guildId).getCustomCommands();
}

/**
 * Changes the commands in one locked change (Database.updateJson): `change` edits them in
 * place and returns what the caller gets. A change that changes nothing stores nothing.
 */
export async function updateCustomCommands<R>(
	guildId: string,
	change: (commands: CustomCommands) => NotPromise<R>,
): Promise<R> {
	return await new Database(guildId).updateCustomCommands(change);
}
