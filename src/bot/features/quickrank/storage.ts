// The quickrank settings: one JSON value in the guild's settings row (the `quickrank`
// column). Its maps are null-prototype: names are looked up by user text.

import type { NotPromise } from "../../../db/guild-row";
import type { SetupCount } from "../../../observability/db-stats";
import {
	arrayOf,
	jsonSetting,
	literal,
	number,
	object,
	oneOf,
	orElse,
	recordOf,
	snowflake,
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
		byName: map(object({ name: string, role: snowflake.role })),
		/** by a time: the role is for a time under (or over) `ms` */
		byTime: orElse(
			arrayOf(
				object({
					ms: number,
					when: oneOf(literal("under"), literal("over")),
					role: snowflake.role,
				}),
			),
			() => [],
		),
		/** by a custom emoji's id: the role */
		byEmoji: map(snowflake.role),
		/** by role id: the roles giving it also gives (none: a rank with no other way to give it) */
		alsoGives: map(arrayOf(snowflake.role)),
	},
	{
		/** who may give ranks without Manage Roles */
		managerRole: snowflake.role,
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

/** For the product stats: a server with any rank. */
export const quickrankSetup: SetupCount = {
	column: "quickrank",
	features: ["quickrank"],
	count(stored, guildId) {
		const c = setting.read(stored, guildId);
		const any =
			c.byTime.length > 0 ||
			[c.byName, c.byEmoji, c.alsoGives].some(
				(m) => Object.keys(m).length > 0,
			);
		return { features: any ? ["quickrank"] : [] };
	},
};
