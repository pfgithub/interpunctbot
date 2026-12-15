// Quickrank settings from a test: ranks written as the /quickrank panel stores them
// (src/bot/features/quickrank/storage.ts), for a server set up before the bot sees it.

/** A role, or anything with its id. */
type Id = { id: string };

/** The ranks a test starts with. */
export type Ranks = {
	/** a rank name → its role */
	named?: [string, Id][];
	/** "under N minutes" → its role */
	times?: [number, Id][];
	/** "over N minutes" → its role: stored by the old bot only, and gives nothing */
	timesOver?: [number, Id][];
	/** a custom emoji → its role */
	emojis?: [Id, Id][];
	/** a role → a role it also gives */
	provides?: [Id, Id][];
	/** roles that are ranks with no name, emoji or time (given from the member's message) */
	bare?: Id[];
	/** who may give ranks without Manage Roles */
	managerRole?: Id;
};

/** `ranks` as the stored quickrank settings. */
export function quickrankSettings(ranks: Ranks): object {
	const alsoGives: Record<string, string[]> = {};
	for (const role of ranks.bare ?? []) alsoGives[role.id] = [];
	for (const [from, to] of ranks.provides ?? [])
		(alsoGives[from.id] ??= []).push(to.id);
	return {
		byName: Object.fromEntries(
			(ranks.named ?? []).map(([name, role]) => [
				name.toLowerCase(),
				{ name, role: role.id },
			]),
		),
		byTime: [
			...(ranks.times ?? []).map(([minutes, role]) => ({
				ms: minutes * 60_000,
				when: "under",
				role: role.id,
			})),
			...(ranks.timesOver ?? []).map(([minutes, role]) => ({
				ms: minutes * 60_000,
				when: "over",
				role: role.id,
			})),
		],
		byEmoji: Object.fromEntries(
			(ranks.emojis ?? []).map(([e, role]) => [e.id, role.id]),
		),
		alsoGives,
		...(ranks.managerRole ? { managerRole: ranks.managerRole.id } : {}),
	};
}
