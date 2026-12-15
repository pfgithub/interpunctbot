// Autoban's words: one JSON list in the guild's row (the `autoban` column).

import { arrayOf, jsonSetting, string } from "../../../db/stored-json";
import type { SetupCount } from "../../../observability/db-stats";

const setting = jsonSetting("autoban", arrayOf(string), () => []);

export const loadAutobanWords = (guildId: string): Promise<string[]> =>
	setting.load(guildId);

/** Adds the words it doesn't have yet, in one locked change; returns the whole list. */
export function addAutobanWords(
	guildId: string,
	added: string[],
): Promise<string[]> {
	return setting.update(guildId, (all) => {
		for (const word of new Set(added))
			if (!all.includes(word)) all.push(word);
		return [...all];
	});
}

/** Removes these words, in one locked change; returns the whole list. */
export function removeAutobanWords(
	guildId: string,
	removed: ReadonlySet<string>,
): Promise<string[]> {
	return setting.update(guildId, (all) => {
		const kept = all.filter((w) => !removed.has(w));
		all.splice(0, all.length, ...kept);
		return kept;
	});
}

/** For the product stats: a server with any autoban word. */
export const autobanSetup: SetupCount = {
	column: "autoban",
	features: ["autoban"],
	count: (stored, guildId) => ({
		features: setting.read(stored, guildId).length ? ["autoban"] : [],
	}),
};
