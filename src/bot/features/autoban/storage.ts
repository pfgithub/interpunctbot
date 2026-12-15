// Autoban's words: one JSON list in the guild's row (the `autoban` column).

import { arrayOf, jsonSetting, string } from "../../../db/stored-json";
import type { SetupCount } from "../../../observability/db-stats";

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

/** For the product stats: a server with any autoban word. */
export const autobanSetup: SetupCount = {
	column: "autoban",
	features: ["autoban"],
	count: (stored, guildId) => ({
		features: setting.read(stored, guildId).length ? ["autoban"] : [],
	}),
};
