// A server's custom commands, quote lists and panel commands, by lowercase name: the
// guild row's `searchablePastebins` JSON, read through Database's row (Database.ts), which
// also lists the old `quotes` column as the list `quote` and old bare pastebin ids as
// lists. Writing stores every entry in today's shape.

import Database, {
	type CustomCommandsField,
	type NotPromise,
} from "../../../Database";

export type CustomCommands = CustomCommandsField;
export type CustomCommand = CustomCommands[string];

/** null-prototype: names are user text */
export async function customCommands(guildId: string): Promise<CustomCommands> {
	return await new Database(guildId).getCustomCommands();
}

/**
 * Changes the commands: `change` edits them in place and returns what the caller gets. A
 * change that changes nothing stores nothing. A read, then a write of every command: two
 * changes at the same moment can lose one.
 */
export async function updateCustomCommands<R>(
	guildId: string,
	change: (commands: CustomCommands) => NotPromise<R>,
): Promise<R> {
	const db = new Database(guildId);
	const commands = await db.getCustomCommands();
	const before = JSON.stringify(commands);
	const result = change(commands);
	if (JSON.stringify(commands) !== before)
		await db.setCustomCommands(commands);
	return result;
}
