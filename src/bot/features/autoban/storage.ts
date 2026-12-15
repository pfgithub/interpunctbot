// Autoban's words: one JSON list in the guild's row (the `autoban` column).

import { arrayOf, jsonSetting, string } from "../../../db/stored-json";

const setting = jsonSetting("autoban", arrayOf(string), () => []);

export const loadAutobanWords = (guildId: string): Promise<string[]> =>
	setting.load(guildId);

/** Adds the words, in one locked change; returns the whole list. */
export function addAutobanWords(
	guildId: string,
	added: string[],
): Promise<string[]> {
	return setting.update(guildId, (all) => {
		all.push(...added);
		return [...all];
	});
}

export const saveAutobanWords = (guildId: string, all: string[]) =>
	setting.save(guildId, all);
