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
import { nullProto } from "../../../lib/safekeys";

/** a map, or an empty one (null-prototype, like the ones recordOf reads) where older settings don't have it */
const map = <T>(entry: Check<T>) =>
	orElse(recordOf(entry), () => nullProto<Record<string, T>>());

const STORED = object(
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
		/** by its emoji (a custom emoji's id, or a unicode emoji): the role */
		byEmoji: map(snowflake.role),
		/** by role id: the roles giving it also gives (none: a rank with no other way to give it) */
		alsoGives: map(arrayOf(snowflake.role)),
		/** who may give every rank without Manage Roles */
		managerRoles: orElse(arrayOf(snowflake.role), () => []),
	},
	{
		/** the one role settings stored before managerRoles had: read into managerRoles */
		managerRole: snowflake.role,
	},
);

/** The settings as stored, with an older single `managerRole` moved into `managerRoles`. */
const CONFIG: Check<Omit<Infer<typeof STORED>, "managerRole">> = (
	v,
	path,
	problems,
) => {
	const stored = STORED(v, path, problems);
	if (!stored) return undefined;
	const { managerRole, ...config } = stored;
	if (managerRole && !config.managerRoles.includes(managerRole))
		config.managerRoles = [...config.managerRoles, managerRole];
	return config;
};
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
