// The quickrank settings: one JSON value in the guild's settings row (the `quickrank`
// column), read and written through Database's cached row. Its maps are null-prototype:
// names are looked up by user text.

import Database, {
	type NotPromise,
	type QuickrankField,
} from "../../../Database";

export type QuickrankConfig = QuickrankField;

export async function quickrankConfig(
	guildId: string,
): Promise<QuickrankConfig> {
	return await new Database(guildId).getQuickrank();
}

/**
 * Changes the settings: `change` edits them in place and returns what the caller gets. A
 * change that changes nothing stores nothing. A read, then a write of every setting: two
 * changes at the same moment can lose one.
 */
export async function updateQuickrankConfig<R>(
	guildId: string,
	change: (config: QuickrankConfig) => NotPromise<R>,
): Promise<R> {
	const db = new Database(guildId);
	const config = await db.getQuickrank();
	const before = JSON.stringify(config);
	const result = change(config);
	if (JSON.stringify(config) !== before) await db.setQuickrank(config);
	return result;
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
