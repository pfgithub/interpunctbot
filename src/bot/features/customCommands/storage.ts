// A server's custom commands, quote lists and panel commands, by lowercase name: the
// guild row's `searchablePastebins` JSON, read through Database's row (Database.ts), which
// also lists the old `quotes` column as the list `quote` and old bare pastebin ids as
// lists. Writing stores every entry in today's shape.

import Database, { type CustomCommandsField } from "../../../Database";

export type CustomCommands = CustomCommandsField;
export type CustomCommand = CustomCommands[string];

/** null-prototype: names are user text */
export async function customCommands(guildId: string): Promise<CustomCommands> {
	return await new Database(guildId).getCustomCommands();
}

export async function setCustomCommands(
	guildId: string,
	commands: CustomCommands,
): Promise<void> {
	await new Database(guildId).setCustomCommands(commands);
}
