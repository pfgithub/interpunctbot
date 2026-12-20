// Autodelete delete rules that exist now delete only in their own channels: each one with
// channels gets `exactChannels: true`, so a rule converted from the old commands (which
// deleted only in the channel itself) doesn't start deleting in the channel's threads, or
// in the channels of a category it names. A rule made in the panel from here on covers them
// unless "Only in these channels" is chosen there. A rule for every channel has nothing to
// keep it to, and is left as it is.
//
// A delete rule that waits longer than a year (`afterMs` over MAX_AFTER_MS,
// src/bot/features/autodelete/storage.ts) is removed: the bot doesn't read such a rule.
//
// down takes `exactChannels` off every rule, so the rules delete in threads and categories'
// channels again; the removed rules don't come back.
//
// Self-contained on purpose: a migration has to run the same forever, so it declares its own
// helpers instead of importing src/, which changes.

/** @typedef {import("knex").Knex} Knex */

const BATCH = 500;

/** A year, as the duration argument reads "1 year" (365.2425 days): the longest wait. */
const MAX_AFTER_MS = 31_556_952_000;

/** A json column's value: SQLite returns the text, Postgres the parsed value. */
function json(/** @type {unknown} */ value) {
	if (value == null || value === "") return undefined;
	if (typeof value !== "string") return /** @type {unknown} */ (value);
	try {
		return /** @type {unknown} */ (JSON.parse(value));
	} catch {
		return undefined;
	}
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObject = (v) =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Each row of `guilds` with autodelete rules, a batch at a time: `change` gives the rules
 * in their new form, or undefined to leave the row.
 * @param {Knex} knex
 * @param {(rules: unknown[]) => unknown[] | undefined} change
 */
async function eachGuild(knex, change) {
	let after = "";
	for (;;) {
		/** @type {{ id: string, autodelete: unknown }[]} */
		const rows = await knex("guilds")
			.where("id", ">", after)
			.whereNotNull("autodelete")
			.orderBy("id")
			.limit(BATCH)
			.select("id", "autodelete");
		if (!rows.length) return;
		for (const row of rows) {
			const all = json(row.autodelete);
			if (!isObject(all) || !Array.isArray(all.rules)) continue;
			const rules = change(all.rules);
			if (rules)
				await knex("guilds")
					.where({ id: row.id })
					.update({ autodelete: JSON.stringify({ ...all, rules }) });
		}
		after = String(rows[rows.length - 1]?.id);
	}
}

/** @param {unknown} r @returns {r is Record<string, unknown>} */
const isDelete = (r) => isObject(r) && r.type === "delete";

/** @param {unknown[]} rules */
function rulesUp(rules) {
	if (!rules.some(isDelete)) return undefined;
	return rules.flatMap((r) => {
		if (!isObject(r) || r.type !== "delete") return [r];
		if (typeof r.afterMs === "number" && r.afterMs > MAX_AFTER_MS)
			return [];
		const named = Array.isArray(r.channels) && r.channels.length > 0;
		return [named ? { ...r, exactChannels: true } : r];
	});
}

/** @param {unknown[]} rules */
function rulesDown(rules) {
	if (!rules.some((r) => isDelete(r) && Object.hasOwn(r, "exactChannels")))
		return undefined;
	return rules.map((r) => {
		if (!isObject(r) || r.type !== "delete") return r;
		const { exactChannels: _, ...rest } = r;
		return rest;
	});
}

/** @param {Knex} knex */
exports.up = async (knex) => {
	await eachGuild(knex, rulesUp);
};

/** @param {Knex} knex */
exports.down = async (knex) => {
	await eachGuild(knex, rulesDown);
};
