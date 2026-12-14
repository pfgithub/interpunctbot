// Server settings that change how the bot answers: the prefix, who sees errors,
// fun. Columns of the guild's row, read and written through Database's cached
// row, which the framework and the dispatcher read too.

import Database from "../../../db/guild-row";

/** always, admins (Manage Server), never */
export type Audience = "always" | "admins" | "never";

export async function setPrefix(
	guildId: string,
	prefix: string,
): Promise<void> {
	await new Database(guildId).setPrefix(prefix);
}

export async function setCommandErrors(
	guildId: string,
	to: Audience,
): Promise<void> {
	await new Database(guildId).setCommandErrors(to);
}

export async function getUnknownCommandMessages(
	guildId: string,
): Promise<Audience> {
	return await new Database(guildId).getUnknownCommandMessages();
}

export async function setUnknownCommandMessages(
	guildId: string,
	to: Audience,
): Promise<void> {
	await new Database(guildId).setUnknownCommandMessages(to);
}

export async function setFunEnabled(
	guildId: string,
	enabled: boolean,
): Promise<void> {
	await new Database(guildId).setFunEnabled(enabled);
}
