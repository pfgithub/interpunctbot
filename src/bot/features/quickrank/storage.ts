// The quickrank settings: one JSON value in the guild's settings row (the `quickrank`
// column). Its maps are null-prototype: names are looked up by user text.

import type { NotPromise } from "../../../db/guild-row";
import {
	arrayOf,
	jsonSetting,
	literal,
	number,
	object,
	oneOf,
	orElse,
	recordOf,
	string,
	type Check,
	type Infer,
} from "../../../db/stored-json";

const role = object({ role: string });
/** an empty map, null-prototype like the ones recordOf reads */
const empty = <T>() => Object.create(null) as Record<string, T>;
/** a map, or an empty one where older settings don't have it */
const map = <T>(entry: Check<T>) => orElse(recordOf(entry), empty<T>);

const CONFIG = object(
	{
		/** by the name typed (lower case): `ip!rank name` looks it up */
		nameAlias: map(object({ name: string, role: string })),
		/** roles given for time in the server: less (<) or more (>) than `ms` */
		timeAlias: orElse(
			arrayOf(
				object({
					ms: number,
					ltgt: oneOf(literal("<"), literal(">")),
					role: string,
				}),
			),
			() => [],
		),
		/** by the emoji's id */
		emojiAlias: map(role),
		/** by role id: the roles giving it also gives */
		providesAlias: map(arrayOf(role)),
	},
	{
		/** who may give ranks without Manage Roles */
		managerRole: string,
	},
);
export type QuickrankConfig = Infer<typeof CONFIG>;

// a server that hasn't set any: what the check fills in for older settings
const setting = jsonSetting("quickrank", CONFIG, () => CONFIG({}, "", [])!);

export const loadQuickrankConfig = (
	guildId: string,
): Promise<QuickrankConfig> => setting.load(guildId);

/**
 * Changes the settings in one locked change: `change` edits them in place and returns what
 * the caller gets. A change that changes nothing stores nothing.
 */
export const updateQuickrankConfig = <R>(
	guildId: string,
	change: (value: QuickrankConfig) => NotPromise<R>,
): Promise<R> => setting.update(guildId, change);

/** Every role quickrank gives: by emoji, name, time or as a provided role's source. */
export function quickrankRoles(config: QuickrankConfig): Set<string> {
	return new Set([
		...Object.values(config.emojiAlias).map((r) => r.role),
		...Object.values(config.nameAlias).map((r) => r.role),
		...config.timeAlias.map((r) => r.role),
		...Object.keys(config.providesAlias),
	]);
}

/** The roles a rank gives directly: by emoji, name or (<) time; not the provided ones. */
export function rankRoles(config: QuickrankConfig): Set<string> {
	return new Set([
		...Object.values(config.emojiAlias).map((r) => r.role),
		...Object.values(config.nameAlias).map((r) => r.role),
		...config.timeAlias.filter((t) => t.ltgt === "<").map((r) => r.role),
	]);
}

/** `roleIds` and every role they provide, following chains. */
export function withProvidedRoles(
	roleIds: readonly string[],
	config: QuickrankConfig,
): string[] {
	const all = new Set(roleIds);
	for (const id of all)
		for (const provided of config.providesAlias[id] ?? [])
			all.add(provided.role);
	return [...all];
}
