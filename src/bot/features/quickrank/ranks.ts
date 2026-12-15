// Ranks as the panel and the menus show them: a role and every way to give it. The stored
// settings (storage.ts) list each way on its own (by name, emoji, time and what a role
// also gives); this file reads ranks out of them and writes ranks into them.

import type { GuildLookup } from "../../framework";
import type { QuickrankConfig } from "./storage";

/** A rank: a role and the ways to give it. */
export type Rank = {
	role: string;
	/** typed after /rank; as they were set (the lookup is lower case) */
	names: string[];
	/** a custom emoji's id */
	emoji?: string;
	/** "under this long": /rank sub-N and Give a rank's time give it */
	time?: number;
	/** the roles it also gives */
	gives: string[];
};

/** Discord's limit for a select's options. */
export const MAX_SELECT_OPTIONS = 25;

/** Every role that is a rank: given by a name, an emoji or a time, or giving others. */
export function rankRoleIds(config: QuickrankConfig): Set<string> {
	return new Set([
		...Object.values(config.byEmoji),
		...Object.values(config.byName).map((r) => r.role),
		...config.byTime.map((r) => r.role),
		...Object.keys(config.alsoGives),
	]);
}

/** The roles a rank gives directly: by emoji, name or a time under; not the ones they also give. */
export function directRankRoles(config: QuickrankConfig): Set<string> {
	return new Set([
		...Object.values(config.byEmoji),
		...Object.values(config.byName).map((r) => r.role),
		...config.byTime.filter((t) => t.when === "under").map((r) => r.role),
	]);
}

/** `roleIds` and every role they also give, following chains. */
export function withAlsoGiven(
	roleIds: readonly string[],
	config: QuickrankConfig,
): string[] {
	const all = new Set(roleIds);
	for (const id of all)
		for (const also of config.alsoGives[id] ?? []) all.add(also);
	return [...all];
}

/** The ranks in the settings, highest role first. */
export function ranksOf(
	guilds: Pick<GuildLookup, "role">,
	guildId: string,
	config: QuickrankConfig,
): Rank[] {
	const position = (id: string) => guilds.role(guildId, id)?.position ?? -1;
	return [...rankRoleIds(config)]
		.map((role) => {
			const time = config.byTime.find(
				(t) => t.role === role && t.when === "under",
			)?.ms;
			const emoji = Object.entries(config.byEmoji).find(
				([, r]) => r === role,
			)?.[0];
			return {
				role,
				names: Object.values(config.byName)
					.filter((n) => n.role === role)
					.map((n) => n.name),
				...(emoji === undefined ? {} : { emoji }),
				...(time === undefined ? {} : { time }),
				// eslint-disable-next-line local/no-proto-key-lookup -- alsoGives is null-prototype (quickrank storage)
				gives: config.alsoGives[role] ?? [],
			};
		})
		.sort((a, b) => position(b.role) - position(a.role));
}

/** Takes a role's names, emoji, "under" time and what it also gives out of the settings. */
export function removeRank(config: QuickrankConfig, role: string): void {
	for (const [key, r] of Object.entries(config.byName))
		if (r.role === role) delete config.byName[key];
	for (const [key, r] of Object.entries(config.byEmoji))
		if (r === role) delete config.byEmoji[key];
	config.byTime = config.byTime.filter(
		(t) => !(t.role === role && t.when === "under"),
	);
	delete config.alsoGives[role];
}

/** Puts `rank` in the settings, in place of the rank of the role `replacing` (if any). */
export function saveRank(
	config: QuickrankConfig,
	rank: Rank,
	replacing?: string,
): void {
	if (replacing) removeRank(config, replacing);
	removeRank(config, rank.role);
	for (const name of rank.names)
		config.byName[name.toLowerCase()] = { name, role: rank.role };
	if (rank.emoji) config.byEmoji[rank.emoji] = rank.role;
	if (rank.time !== undefined)
		config.byTime.push({ ms: rank.time, when: "under", role: rank.role });
	// a rank with no other way (given from the member's message only) is kept by its entry
	const otherWay = rank.names.length || rank.emoji || rank.time !== undefined;
	if (rank.gives.length || !otherWay)
		config.alsoGives[rank.role] = [...rank.gives];
}

/** "a, b and c" */
export function andList(items: readonly string[]): string {
	if (items.length < 2) return items.join("");
	return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The roles as mentions. */
export const roleMentions = (ids: readonly string[]): string[] =>
	ids.map((id) => `<@&${id}>`);
