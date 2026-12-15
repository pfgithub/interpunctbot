// Autoban's words: one JSON list in the guild's row (the `autoban` column).

import GuildRow from "../../../db/guild-row";
import { arrayOf, readStored, string } from "../../../db/stored-json";

const read = (stored: unknown, guildId: string): string[] =>
	readStored(stored, arrayOf(string), [], "guilds.autoban", guildId);

export async function autobanWords(guildId: string): Promise<string[]> {
	return read(await new GuildRow(guildId).get("autoban"), guildId);
}

/** Adds the words, in one locked change; returns the whole list. */
export async function addAutobanWords(
	guildId: string,
	words: string[],
): Promise<string[]> {
	return await new GuildRow(guildId).updateJson(
		"autoban",
		(stored) => read(stored, guildId),
		(all) => {
			all.push(...words);
			return [...all];
		},
	);
}

export async function setAutobanWords(
	guildId: string,
	words: string[],
): Promise<void> {
	await new GuildRow(guildId).setJson("autoban", words);
}
