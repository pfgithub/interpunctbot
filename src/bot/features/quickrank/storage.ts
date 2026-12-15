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

/** an empty map, null-prototype like the ones recordOf reads */
const empty = <T>() => Object.create(null) as Record<string, T>;
/** a map, or an empty one where older settings don't have it */
const map = <T>(entry: Check<T>) => orElse(recordOf(entry), empty<T>);

const CONFIG = object(
	{
		/** by the name typed, lower case (`rank` looks it up): the name as set, and the role */
		byName: map(object({ name: string, role: string })),
		/** by a time: the role is for a time under (or over) `ms` */
		byTime: orElse(
			arrayOf(
				object({
					ms: number,
					when: oneOf(literal("under"), literal("over")),
					role: string,
				}),
			),
			() => [],
		),
		/** by a custom emoji's id: the role */
		byEmoji: map(string),
		/** by role id: the roles giving it also gives */
		alsoGives: map(arrayOf(string)),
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
		...Object.values(config.byEmoji),
		...Object.values(config.byName).map((r) => r.role),
		...config.byTime.map((r) => r.role),
		...Object.keys(config.alsoGives),
	]);
}

/** The roles a rank gives directly: by emoji, name or a time under; not the ones they also give. */
export function rankRoles(config: QuickrankConfig): Set<string> {
	return new Set([
		...Object.values(config.byEmoji),
		...Object.values(config.byName).map((r) => r.role),
		...config.byTime.filter((t) => t.when === "under").map((r) => r.role),
	]);
}

/** `roleIds` and every role they also give, following chains. */
export function withProvidedRoles(
	roleIds: readonly string[],
	config: QuickrankConfig,
): string[] {
	const all = new Set(roleIds);
	for (const id of all)
		for (const also of config.alsoGives[id] ?? []) all.add(also);
	return [...all];
}
