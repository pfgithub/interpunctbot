// The quickrank settings: one JSON value in the guild's settings row (the `quickrank`
// column). Its maps are null-prototype: names are looked up by user text.

import GuildRow, { type NotPromise } from "../../../db/guild-row";
import {
	arrayOf,
	literal,
	number,
	object,
	oneOf,
	readStored,
	recordOf,
	string,
} from "../../../db/stored-json";

export type QuickrankConfig = {
	nameAlias: { [safeLCName: string]: { name: string; role: string } };
	timeAlias: { ms: number; ltgt: "<" | ">"; role: string }[];
	emojiAlias: { [key: string]: { role: string } };
	providesAlias: { [roleID: string]: { role: string }[] };
	managerRole?: string;
};

const role = object({ role: string });
// the maps are null-prototype (recordOf): nameAlias is looked up by user text (`ip!rank name`)
const CHECK = object(
	{},
	{
		nameAlias: recordOf(object({ name: string, role: string })),
		timeAlias: arrayOf(
			object({
				ms: number,
				ltgt: oneOf(literal("<"), literal(">")),
				role: string,
			}),
		),
		emojiAlias: recordOf(role),
		providesAlias: recordOf(arrayOf(role)),
		managerRole: string,
	},
);

/** The stored settings, or a server's that hasn't set any, with what older ones lack filled in. */
function configFrom(stored: unknown, guildId: string): QuickrankConfig {
	const res = readStored(stored, CHECK, {}, "guilds.quickrank", guildId);
	const empty = <T>() => Object.create(null) as Record<string, T>;
	return {
		...res,
		nameAlias: res.nameAlias ?? empty(),
		timeAlias: res.timeAlias ?? [],
		emojiAlias: res.emojiAlias ?? empty(),
		providesAlias: res.providesAlias ?? empty(),
	};
}

export async function quickrankConfig(
	guildId: string,
): Promise<QuickrankConfig> {
	return configFrom(await new GuildRow(guildId).get("quickrank"), guildId);
}

/**
 * Changes the settings in one locked change (GuildRow.updateJson): `change` edits them in
 * place and returns what the caller gets. A change that changes nothing stores nothing.
 */
export async function updateQuickrankConfig<R>(
	guildId: string,
	change: (config: QuickrankConfig) => NotPromise<R>,
): Promise<R> {
	return await new GuildRow(guildId).updateJson(
		"quickrank",
		(stored) => configFrom(stored, guildId),
		change,
	);
}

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
