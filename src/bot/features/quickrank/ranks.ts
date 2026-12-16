// Ranks as the panel and the menus show them: a role and every way to give it. The stored
// settings (storage.ts) list each way on its own (by name, emoji, time and what a role
// also gives); this file reads ranks out of them and writes ranks into them.

import { comparePositions } from "../../../lib/role-order";
import {
	mention,
	Text,
	type Catalog,
	type GuildLookup,
	type Plain,
} from "../../framework";
import type { QuickrankConfig } from "./storage";
import type { GuildId, RoleId } from "../../../lib/snowflake";
import { optional } from "../../../lib/optional";

/** A rank: a role and the ways to give it. */
export type Rank = {
	role: RoleId;
	/** typed after /rank; as they were set (the lookup is lower case) */
	names: string[];
	/** a custom emoji's id */
	emoji?: string;
	/** "under this long": /rank sub-N and Give a rank's time give it */
	time?: number;
	/** the roles it also gives */
	gives: RoleId[];
};

/** Every role that is a rank: given by a name, an emoji or a time, or giving others. */
export function rankRoleIds(config: QuickrankConfig): Set<RoleId> {
	return new Set([
		...Object.values(config.byEmoji),
		...Object.values(config.byName).map((r) => r.role),
		...config.byTime.map((r) => r.role),
		// alsoGives is keyed by role id
		...(Object.keys(config.alsoGives) as RoleId[]),
	]);
}

/** `roleIds` and every role they also give, following chains. */
export function withAlsoGiven(
	roleIds: readonly RoleId[],
	config: QuickrankConfig,
): RoleId[] {
	const all = new Set(roleIds);
	for (const id of all)
		for (const also of config.alsoGives[id] ?? []) all.add(also);
	return [...all];
}

/** The custom emoji (its id) that gives `role` by reaction, if one does. */
export const rankEmoji = (
	config: QuickrankConfig,
	role: RoleId,
): string | undefined =>
	Object.entries(config.byEmoji).find(([, r]) => r === role)?.[0];

/** The ranks in the settings, highest role first. */
export function ranksOf(
	guilds: Pick<GuildLookup, "role">,
	guildId: GuildId,
	config: QuickrankConfig,
): Rank[] {
	// a role the server doesn't have goes last
	const ordered = (id: RoleId) =>
		guilds.role(guildId, id) ?? { id, position: -1 };
	return [...rankRoleIds(config)]
		.map((role) => {
			const time = config.byTime.find(
				(t) => t.role === role && t.when === "under",
			)?.ms;
			const emoji = rankEmoji(config, role);
			return {
				role,
				names: Object.values(config.byName)
					.filter((n) => n.role === role)
					.map((n) => n.name),
				...optional("emoji", emoji),
				...optional("time", time),
				gives: config.alsoGives[role] ?? [],
			};
		})
		.sort((a, b) => comparePositions(ordered(b.role), ordered(a.role)));
}

/** Takes a role's names, emoji, "under" time and what it also gives out of the settings. */
export function removeRank(config: QuickrankConfig, role: RoleId): void {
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
	replacing?: RoleId,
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

/** A role as a mention that pings nobody. */
export const roleMention = (id: string): Text =>
	mention({ role: id, ping: false });

/** Texts as a list in `t`'s words: "A, B and C". */
export const textList = (t: Catalog, texts: readonly Text[]): Text =>
	// the list's words are the catalog's, its items markdown already
	new Text(
		t.framework.format.list(
			texts.map((x) => x.markdown),
			"and",
		),
	);

/** The roles as a list of mentions that ping nobody: "@A, @B and @C". */
export const roleList = (t: Catalog, ids: readonly string[]): Text =>
	textList(t, ids.map(roleMention));

/** A catalog text cut to `max` characters, where Discord allows no more. */
export const cut = (text: Plain, max: number): Plain =>
	// eslint-disable-next-line local/no-unlocalized-text -- the start of a catalog text
	text.slice(0, max) as Plain;
