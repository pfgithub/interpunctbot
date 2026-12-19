// Autoban's setting, in the guild's row (the `autoban` column): the words, and the channel
// where the bot says who it banned. Older rows hold the list of words alone.

import {
	arrayOf,
	jsonSetting,
	object,
	snowflake,
	string,
	type Check,
} from "../../../db/stored-json";
import type { ChannelId } from "../../../lib/snowflake";
import type { SetupCount } from "../../../observability/db-stats";

type Autoban = { words: string[]; channel?: ChannelId };

const words = arrayOf(string);
const current = object({ words }, { channel: snowflake.channel });

/** The object, or the list of words older rows hold. */
const storedForm: Check<Autoban> = (v, path, problems) => {
	if (!Array.isArray(v)) return current(v, path, problems);
	const list = words(v, path, problems);
	return list && { words: list };
};

const setting = jsonSetting("autoban", storedForm, () => ({ words: [] }));

export const loadAutobanWords = async (guildId: string): Promise<string[]> =>
	(await setting.load(guildId)).words;

export const loadAutoban = (guildId: string): Promise<Autoban> =>
	setting.load(guildId);

/**
 * Adds the words it doesn't have yet in any letter case (matching ignores case), in one
 * locked change; returns the whole list, the words it added, and the typed words that
 * were listed already (each once).
 */
export function addAutobanWords(
	guildId: string,
	typed: string[],
): Promise<{ words: string[]; added: string[]; already: string[] }> {
	return setting.update(guildId, (a) => {
		const listed = new Set(a.words.map((w) => w.toLowerCase()));
		const seen = new Set<string>();
		const added: string[] = [];
		const already: string[] = [];
		for (const word of typed) {
			const key = word.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			if (listed.has(key)) already.push(word);
			else {
				added.push(word);
				a.words.push(word);
			}
		}
		return { words: [...a.words], added, already };
	});
}

/** Removes these words, in one locked change; returns the whole list. */
export function removeAutobanWords(
	guildId: string,
	removed: ReadonlySet<string>,
): Promise<string[]> {
	return setting.update(guildId, (a) => {
		a.words = a.words.filter((w) => !removed.has(w));
		return [...a.words];
	});
}

/** Where the bot says who it banned (undefined: nowhere). */
export function saveAutobanChannel(
	guildId: string,
	channel: ChannelId | undefined,
): Promise<void> {
	return setting.update(guildId, (a) => {
		if (channel) a.channel = channel;
		else delete a.channel;
	});
}

/** For the product stats: a server with any autoban word. */
export const autobanSetup: SetupCount = {
	column: "autoban",
	features: ["autoban"],
	count: (stored, guildId) => ({
		features: setting.read(stored, guildId).words.length ? ["autoban"] : [],
	}),
};
