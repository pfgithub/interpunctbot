// Autoban's words: one JSON list in the guild's row (the `autoban` column).

import GuildRow, { tryParse } from "../../../db/guild-row";

export async function autobanWords(guildId: string): Promise<string[]> {
	return await new GuildRow(guildId).getJson<string[]>("autoban", []);
}

/** Adds the words, in one locked change; returns the whole list. */
export async function addAutobanWords(
	guildId: string,
	words: string[],
): Promise<string[]> {
	return await new GuildRow(guildId).updateJson(
		"autoban",
		(stored) => tryParse<string[]>(stored, []),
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
